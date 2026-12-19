// SPDX-License-Identifier: GPL-3.0-or-later
// Subscriptions, recurring revenue, payments and webhook deliveries from Paddle. Needs an API key
// with read permissions only (README.md, step 3): subscription.read, transaction.read,
// notification.read.
import { getJson, type Env } from '../env'
import { dayOf, lastDays } from '../util'

interface Money {
  amount: string
  currency_code: string
}
interface Sub {
  status: string
  currency_code: string
  billing_cycle: { interval: 'day' | 'week' | 'month' | 'year'; frequency: number }
  items: Array<{ quantity: number; price: { unit_price: Money } }>
  scheduled_change: { action: string } | null
  started_at: string | null
  created_at: string
}
interface Txn {
  status: string
  origin: string
  billed_at: string | null
  created_at: string
  details: { payout_totals: Record<string, string> | null; totals: Record<string, string> } | null
}
interface Page<T> {
  data: T[]
  meta: { pagination?: { next: string; has_more: boolean } }
}

const PER_MONTH = { day: 30.44, week: 4.345, month: 1, year: 1 / 12 } as const

async function all<T>(env: Env, path: string, maxPages = 5): Promise<T[]> {
  const base = env.PADDLE_ENV === 'production' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com'
  const headers = { Authorization: `Bearer ${env.PADDLE_API_KEY}` }
  let url: string | null = `${base}${path}`
  const out: T[] = []
  for (let i = 0; url && i < maxPages; i++) {
    const page: Page<T> = await getJson<Page<T>>(url, { headers })
    out.push(...page.data)
    url = page.meta.pagination?.has_more ? page.meta.pagination.next : null
  }
  return out
}

/** Monthly value of one subscription, in its currency's minor units. */
export function monthlyValue(s: Sub): number {
  const each = s.items.reduce((sum, it) => sum + Number(it.price.unit_price.amount) * (it.quantity || 1), 0)
  return (each * PER_MONTH[s.billing_cycle.interval]) / (s.billing_cycle.frequency || 1)
}

export async function paddleStats(env: Env, days: number) {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const [subs, txns, failedHooks] = await Promise.all([
    all<Sub>(env, '/subscriptions?per_page=200&status=active,trialing,past_due,paused'),
    all<Txn>(env, `/transactions?per_page=200&status=completed,paid,past_due&created_at[GTE]=${encodeURIComponent(since)}`),
    all<{ status: string }>(env, '/notifications?per_page=50&status=failed', 1).catch(() => null),
  ])

  const byStatus: Record<string, number> = {}
  const mrr: Record<string, number> = {} // per currency, minor units; paying subscriptions only
  const trialMrr: Record<string, number> = {} // what trials would add if they all convert
  let canceling = 0
  for (const s of subs) {
    byStatus[s.status] = (byStatus[s.status] ?? 0) + 1
    if (s.scheduled_change?.action === 'cancel') canceling++
    const target = s.status === 'active' || s.status === 'past_due' ? mrr : s.status === 'trialing' ? trialMrr : null
    if (target) target[s.currency_code] = (target[s.currency_code] ?? 0) + monthlyValue(s)
  }

  // Money that reached the business, in the payout currency, after tax and Paddle's fee.
  const daily = new Map(lastDays(days).map((d) => [d, { day: d, earnings: 0, payments: 0 }]))
  let gross = 0
  let tax = 0
  let fee = 0
  let earnings = 0
  let payoutCurrency = ''
  let pastDue = 0
  for (const t of txns) {
    if (t.status === 'past_due') {
      pastDue++
      continue
    }
    const p = t.details?.payout_totals
    if (!p) continue
    payoutCurrency ||= p.currency_code
    const total = Number(p.total ?? 0)
    if (total <= 0) continue // trial sign-ups bill 0
    gross += total
    tax += Number(p.tax ?? 0)
    fee += Number(p.fee ?? 0)
    earnings += Number(p.earnings ?? 0)
    const row = daily.get(dayOf(t.billed_at ?? t.created_at))
    if (row) {
      row.earnings += Number(p.earnings ?? 0)
      row.payments++
    }
  }

  return {
    subscriptions: { byStatus, canceling, total: subs.length },
    mrr, // minor units per currency
    trialMrr,
    revenue: { currency: payoutCurrency, gross, tax, fee, earnings, payments: txns.length - pastDue, pastDue },
    daily: [...daily.values()],
    failedWebhooks: failedHooks?.length ?? null,
  }
}
