// SPDX-License-Identifier: GPL-3.0-or-later
// The paid plan: one plan, a free week that starts once a card is entered, then monthly or
// yearly. Access comes from the database (`public.my_access()`, built with the Paddle webhook);
// the screens read it with useAccess().
//
// VITE_BILLING_ENABLED=1 turns the plan on. Without it (self-hosted copies, and the hosted site
// until checkout is ready) everyone who is signed in has access and the pricing page only shows
// the plan.
import { useSyncExternalStore } from 'react'
import { authMode, getAuth, onAuthChange, supabase } from './auth'

export const BILLING_ENABLED = import.meta.env.VITE_BILLING_ENABLED === '1'

export type Interval = 'month' | 'year'

/** Prices in US dollars before tax. Paddle shows the reader's own currency and tax at checkout.
 * Keep in step with the prices in Paddle. */
export const PRICES: Record<Interval, number> = { month: 4.99, year: 39.99 }
export const INTERVALS: Interval[] = ['year', 'month']
export const TRIAL_DAYS = 7

/** What the plan includes. Keep in step with private.limits (supabase/migrations). */
export const PLAN_FEATURES: string[] = [
  'Turn photos and PDF pages of your chess books into lessons: up to 300 pages a month',
  'Keep up to 10 PDF books in your account',
  'Study with Guess the move, explore lines with the engine, play positions out against the computer',
  'Ask the AI coach about a move: up to 40 questions a day',
  'Your library on every device, and export it any time',
]

export const price = (interval: Interval) => `US$${PRICES[interval].toFixed(2)}`
export const per = (interval: Interval) => (interval === 'year' ? 'year' : 'month')
/** "save 33%": the yearly price against twelve months. */
export const yearlySaving = () => Math.round((1 - PRICES.year / (PRICES.month * 12)) * 100)

export type AccessStatus = 'none' | 'trialing' | 'active' | 'past_due' | 'canceled' | 'granted'

/** One row of `public.my_access()`. */
export interface Access {
  has_access: boolean
  status: AccessStatus
  trial_ends_at: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  interval: Interval | null
}

export type AccessState = { status: 'loading' } | { status: 'ready'; access: Access }

const OPEN: Access = {
  has_access: true,
  status: 'granted',
  trial_ends_at: null,
  current_period_end: null,
  cancel_at_period_end: false,
  interval: null,
}

const NONE: Access = { ...OPEN, has_access: false, status: 'none' }

let state: AccessState = BILLING_ENABLED ? { status: 'loading' } : { status: 'ready', access: OPEN }
let loadedFor: string | null = null
const listeners = new Set<() => void>()
function set(next: AccessState) {
  state = next
  listeners.forEach((fn) => fn())
}

/** The e2e tests' stand-in for a subscription (VITE_FAKE_AUTH builds only). */
export const FAKE_ACCESS_KEY = 'pcb-e2e-access'

async function fetchAccess(): Promise<Access> {
  if (authMode === 'fake') {
    // The stand-in account has access unless a test says otherwise.
    const saved = localStorage.getItem(FAKE_ACCESS_KEY)
    return saved ? { ...NONE, ...(JSON.parse(saved) as Partial<Access>) } : OPEN
  }
  const { data, error } = await supabase().rpc('my_access')
  if (error) throw new Error(error.message)
  const row = (Array.isArray(data) ? data[0] : data) as Access | undefined
  return row ?? NONE
}

/** Reads the signed-in account's access again (after checkout, or when it may have changed). */
export async function refreshAccess(): Promise<void> {
  if (!BILLING_ENABLED) return
  const auth = getAuth()
  if (auth.status !== 'signedIn') {
    loadedFor = null
    return set({ status: 'loading' })
  }
  loadedFor = auth.account.id
  try {
    set({ status: 'ready', access: await fetchAccess() })
  } catch {
    // Can't tell (offline, or billing not deployed yet): don't lock the reader out of their
    // own library over it. The server still refuses paid work without access.
    set({ status: 'ready', access: OPEN })
  }
}

if (BILLING_ENABLED) {
  onAuthChange(() => {
    const auth = getAuth()
    const id = auth.status === 'signedIn' ? auth.account.id : null
    if (id !== loadedFor) void refreshAccess()
  })
}

export function useAccess(): AccessState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => state,
  )
}

/** Starts the free week: Paddle checkout, where the reader enters a card. The payments work
 * fills this in with Paddle.js. */
export async function startCheckout(interval: Interval): Promise<void> {
  if (authMode === 'fake') {
    const ends = new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString()
    localStorage.setItem(
      FAKE_ACCESS_KEY,
      JSON.stringify({ has_access: true, status: 'trialing', trial_ends_at: ends, interval }),
    )
    return refreshAccess()
  }
  throw new Error('Checkout isn’t open yet. Please try again soon.')
}

/** Paddle's customer portal: card, invoices, change plan, cancel. Filled in with the payments
 * work. */
export async function openBillingPortal(): Promise<void> {
  throw new Error('Billing management isn’t open yet. Please try again soon.')
}

/** "14 December 2026". */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** One line about the account's plan, for the account page. */
export function describeAccess(a: Access): string {
  const end = a.current_period_end ? longDate(a.current_period_end) : null
  switch (a.status) {
    case 'trialing':
      return a.trial_ends_at
        ? `Free week: ends on ${longDate(a.trial_ends_at)}. ${a.cancel_at_period_end ? 'You won’t be charged.' : `Then ${price(a.interval ?? 'month')} a ${per(a.interval ?? 'month')}.`}`
        : 'Free week.'
    case 'active':
      return a.cancel_at_period_end && end
        ? `Cancelled: access until ${end}.`
        : `${a.interval === 'year' ? 'Yearly' : 'Monthly'} plan${end ? `, renews on ${end}` : ''}.`
    case 'past_due':
      return 'Your last payment didn’t go through. Please update your card to keep access.'
    case 'canceled':
      return 'Your plan has ended. Your lessons are safe: start again any time.'
    case 'granted':
      return 'Full access.'
    default:
      return 'No plan yet.'
  }
}
