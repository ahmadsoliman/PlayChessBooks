// SPDX-License-Identifier: GPL-3.0-or-later
// Emails the owner about new failures of the backend (README.md, "Alert emails"). Runs every 5
// minutes. What happens between two emails is not lost: it is in the next one.
import type { Env } from './env'
import type { EventKind } from './sources/server'

/** Kinds that send an email, the least minutes between two, and how the email names them. */
const ALERTS: Array<{ kind: EventKind; minutes: number; one: string; many: string; about: string }> = [
  { kind: 'failed', minutes: 30, one: 'failed request', many: 'failed requests', about: 'The API answered HTTP 5xx.' },
  { kind: 'error', minutes: 60, one: 'backend error', many: 'backend errors', about: 'The backend logged an error: a reading that crashed, or a server that did not start.' },
  { kind: 'browser', minutes: 60, one: 'browser error', many: 'browser errors', about: 'A reader’s browser sent an error report.' },
  { kind: 'limit', minutes: 60, one: 'daily limit reached', many: 'daily limits reached', about: 'Someone used up a daily AI limit. The limits are in private.limits (docs/security.md).' },
]
const SHOWN = 5
/** Older news is on the dashboard: an email that could not go out for days doesn't list it all. */
const NEWS_S = 86400

const when = (at: number) => `${new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`

export async function sendAlerts(env: Env, now: Date) {
  const to = env.ADMIN_EMAILS?.split(',')[0].trim()
  if (!env.EMAIL || !env.ALERT_FROM || !to) return
  const s = Math.floor(now.getTime() / 1000)
  const sent = await env.DB.prepare('select kind, last_id, sent_at from server_alerts').all<{ kind: string; last_id: number; sent_at: number }>()
  const titles: string[] = []
  const parts: string[] = []
  const done: D1PreparedStatement[] = []
  for (const a of ALERTS) {
    const last = sent.results.find((r) => r.kind === a.kind)
    // The cron runs a few seconds early or late.
    if (last && s - last.sent_at < a.minutes * 60 - 60) continue
    const news = [a.kind, last?.last_id ?? 0, s - NEWS_S] as const
    const [count, lines] = await env.DB.batch<{ n: number; last: number | null; at: number; text: string }>([
      env.DB.prepare('select count(*) as n, max(id) as last from server_events where kind = ? and id > ? and at >= ?').bind(...news),
      env.DB.prepare(`select at, text from server_events where kind = ? and id > ? and at >= ? order by id desc limit ${SHOWN}`).bind(...news),
    ])
    const { n, last: id } = count.results[0]
    if (!n) continue
    const title = `${n} ${n === 1 ? a.one : a.many}`
    titles.push(title)
    parts.push([
      title.toUpperCase(),
      a.about,
      '',
      ...lines.results.map((l) => `${when(l.at)}\n${l.text}\n`),
      ...(n > SHOWN ? [`and ${n - SHOWN} before these.\n`] : []),
    ].join('\n'))
    done.push(
      env.DB.prepare('insert into server_alerts (kind, last_id, sent_at) values (?, ?, ?) on conflict (kind) do update set last_id = excluded.last_id, sent_at = excluded.sent_at')
        .bind(a.kind, id, s),
    )
  }
  if (!parts.length) return
  // Not sent: nothing is noted as done, so the next run tries again.
  await env.EMAIL.send({
    from: env.ALERT_FROM,
    to,
    subject: `PlayChessBooks: ${titles.join(', ')}`,
    text: `${parts.join('\n')}
The whole log: Cloudflare dashboard > Workers & Pages > playchessbooks-api > Observability. Cloudflare keeps it for 7 days; the metrics dashboard keeps the errors for 30.
`,
  })
  await env.DB.batch(done)
}
