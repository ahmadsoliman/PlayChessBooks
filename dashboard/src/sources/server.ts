// SPDX-License-Identifier: GPL-3.0-or-later
// The backend on Cloudflare: requests, failures, response times, and the errors and warnings it
// logged. Cloudflare sends this Worker a trace of every run of the API's Worker (its
// `tail_consumers`, api/wrangler.jsonc), and the counts are kept in D1. alerts.ts emails about them.
// Kept here instead of read from Workers Logs because those are deleted after 7 days.
import type { Env } from '../env'
import { cleanPath, dayOf, kindOf, lastDays, type Kind } from '../util'
import type { gcpStats } from './gcp'

/** What of a trace this uses (Cloudflare's TraceItem). */
export interface Trace {
  event: { request?: { method: string; url: string }; response?: { status: number } } | null
  eventTimestamp: number | null
  /** "durableObject" for the part that runs the container; every request has one of each. */
  executionModel?: string
  outcome: string
  wallTime?: number
  logs: Array<{ level: string; message: unknown; timestamp: number }>
  exceptions: Array<{ name: string; message: string; timestamp: number }>
}

export type EventKind = Kind | 'failed'
interface Event {
  at: number
  kind: EventKind
  text: string
}
interface Hit {
  day: string
  status: number
  ms: number
}

const KEEP_DAYS = 90
/** The privacy page says that server logs are kept for about 30 days. */
const KEEP_TEXT_DAYS = 30
const MAX_TEXT = 1000
/** From one run of the Worker: a flood of lines must not become a flood of rows. */
const MAX_EVENTS = 20
/** The reader left before the answer; nothing failed. */
const FINE = new Set(['ok', 'canceled', 'responseStreamDisconnected'])

const line = (message: unknown) =>
  (Array.isArray(message) ? message : [message]).map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join(' ').slice(0, MAX_TEXT)

/** The API request and the events in one trace. */
export function readTrace(t: Trace): { hit: Hit | null; events: Event[] } {
  const at = t.eventTimestamp ?? Date.now()
  const events: Event[] = []
  let hit: Hit | null = null
  const req = t.event?.request
  if (req && t.executionModel !== 'durableObject' && req.method !== 'OPTIONS') {
    const path = new URL(req.url).pathname
    // Anything else is a bot looking for weak spots; it gets 404. The app's early call that wakes the
    // server isn't a request anyone waits for, and it would count the whole start as its time.
    if ((path.startsWith('/api/') && path !== '/api/v1/health') || path.startsWith('/files/')) {
      const status = t.event?.response?.status ?? (FINE.has(t.outcome) ? 0 : 500)
      hit = { day: dayOf(at), status, ms: t.wallTime ?? 0 }
      if (status >= 500) events.push({ at, kind: 'failed', text: `${status} ${req.method} ${cleanPath(path)}` })
    }
  }
  for (const e of t.exceptions) events.push({ at: e.timestamp, kind: 'error', text: `${e.name}: ${e.message}`.slice(0, MAX_TEXT) })
  if (!FINE.has(t.outcome) && !t.exceptions.length) events.push({ at, kind: 'error', text: `The Worker ended with "${t.outcome}"` })
  for (const l of t.logs) {
    if (l.level !== 'error' && l.level !== 'warn') continue
    const text = line(l.message)
    events.push({ at: l.timestamp, kind: kindOf(text, l.level === 'warn'), text })
  }
  return { hit, events: events.slice(0, MAX_EVENTS) }
}

/** Times are kept as counts per step of 10%, so the 95th percentile of a day is at most 10% off. */
export const step = (ms: number) => Math.round(1.1 ** Math.ceil(Math.log(Math.max(ms, 1)) / Math.log(1.1) - 1e-9))

export function p95(steps: Array<{ ms: number; n: number }>): number | null {
  const all = steps.reduce((s, x) => s + x.n, 0)
  let seen = 0
  for (const x of [...steps].sort((a, b) => a.ms - b.ms)) {
    seen += x.n
    if (seen >= all * 0.95) return x.ms
  }
  return null
}

export async function record(env: Env, traces: Trace[]) {
  const rows: D1PreparedStatement[] = []
  for (const t of traces) {
    const { hit, events } = readTrace(t)
    if (hit) {
      const { status } = hit
      rows.push(
        env.DB.prepare(
          `insert into server_days (day, requests, s4xx, s5xx) values (?, 1, ?, ?)
           on conflict (day) do update set requests = requests + 1, s4xx = s4xx + excluded.s4xx, s5xx = s5xx + excluded.s5xx`,
        ).bind(hit.day, status >= 400 && status < 500 ? 1 : 0, status >= 500 ? 1 : 0),
        env.DB.prepare('insert into server_times (day, ms, n) values (?, ?, 1) on conflict (day, ms) do update set n = n + 1').bind(hit.day, step(hit.ms)),
      )
    }
    for (const e of events) {
      rows.push(env.DB.prepare('insert into server_events (at, kind, text) values (?, ?, ?)').bind(Math.floor(e.at / 1000), e.kind, e.text))
    }
  }
  if (rows.length) await env.DB.batch(rows)
}

/** Deletes log lines after 30 days, and the counts once they are older than the page can show. */
export async function forget(env: Env, now: Date) {
  const before = now.getTime() - KEEP_DAYS * 86400_000
  await env.DB.batch([
    env.DB.prepare("update server_events set text = '' where at < ? and text <> ''").bind(Math.floor(now.getTime() / 1000) - KEEP_TEXT_DAYS * 86400),
    env.DB.prepare('delete from server_events where at < ?').bind(Math.floor(before / 1000)),
    env.DB.prepare('delete from server_times where day < ?').bind(dayOf(before)),
    env.DB.prepare('delete from server_days where day < ?').bind(dayOf(before)),
  ])
}

/** Seconds the container ran, by day. Cloudflare keeps them for 32 days. */
async function containerSeconds(env: Env, days: number): Promise<Record<string, number>> {
  if (!env.CF_API_TOKEN) return {}
  const since = lastDays(Math.min(days, 31))[0]
  const query = `SELECT toDate(timestamp) AS day, SUM(wallTimeSeconds) AS s FROM events.containerMetrics WHERE timestamp >= '${since}T00:00:00Z' GROUP BY day`
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics/sql?${new URLSearchParams({ query })}`, {
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` },
  })
  if (!r.ok) throw new Error(`Cloudflare's container times: HTTP ${r.status}`)
  const body = (await r.json()) as { data: Array<{ day: string; s: number }> }
  return Object.fromEntries(body.data.map((d) => [d.day, Number(d.s)]))
}

interface Day {
  day: string
  requests: number
  s4xx: number
  s5xx: number
  p95ms: number | null
  errors: number
  warnings: number
  browserErrors: number
  limitHits: number
  /** Seconds a server ran: Cloudflare's container, and Google Cloud Run. */
  containerSec: number
  cloudRunSec: number
}
const COLUMN = { error: 'errors', warning: 'warnings', paywall: 'warnings', browser: 'browserErrors', limit: 'limitHits' } as const

export async function serverStats(env: Env, days: number) {
  const list = lastDays(days)
  const since = Date.parse(list[0]) / 1000
  const [perDay, times, counts, latest, ran] = await Promise.all([
    env.DB.prepare('select day, requests, s4xx, s5xx from server_days where day >= ?').bind(list[0]).all<{ day: string; requests: number; s4xx: number; s5xx: number }>(),
    env.DB.prepare('select day, ms, n from server_times where day >= ?').bind(list[0]).all<{ day: string; ms: number; n: number }>(),
    env.DB.prepare("select date(at, 'unixepoch') as day, kind, count(*) as n from server_events where at >= ? group by 1, 2").bind(since).all<{ day: string; kind: EventKind; n: number }>(),
    env.DB.prepare("select at, kind, text from server_events where at >= ? and text <> '' and kind in ('failed', 'error', 'browser') order by at desc limit 12").bind(since).all<Event>(),
    containerSeconds(env, days).catch((e: unknown) => String(e)),
  ])
  const daily = list.map((day): Day => {
    const d = perDay.results.find((r) => r.day === day)
    const row: Day = {
      day, requests: d?.requests ?? 0, s4xx: d?.s4xx ?? 0, s5xx: d?.s5xx ?? 0,
      p95ms: p95(times.results.filter((t) => t.day === day)),
      errors: 0, warnings: 0, browserErrors: 0, limitHits: 0,
      containerSec: typeof ran === 'string' ? 0 : Math.round(ran[day] ?? 0), cloudRunSec: 0,
    }
    for (const c of counts.results) if (c.day === day && c.kind !== 'failed') row[COLUMN[c.kind]] += c.n
    return row
  })
  return {
    daily,
    latestErrors: latest.results.map((e) => ({ at: new Date(e.at * 1000).toISOString(), kind: e.kind as string, text: e.text.split('\n')[0].slice(0, 240) })),
    problem: typeof ran === 'string' ? ran : null,
  }
}

type Own = Awaited<ReturnType<typeof serverStats>>
type Google = Pick<Awaited<ReturnType<typeof gcpStats>>, 'daily' | 'latestErrors' | 'logsTruncated'>

/** One set of numbers for the backend: it ran on Cloud Run until Dec 29, 2026, and since then on
 * Cloudflare, with Cloud Run as the way back. */
export function together(days: string[], own: Own | null, google: Google | null) {
  const daily = days.map((day): Day => {
    const a = own?.daily.find((d) => d.day === day)
    const b = google?.daily.find((d) => d.day === day)
    const sum = (k: 'requests' | 's4xx' | 's5xx' | 'errors' | 'warnings' | 'browserErrors' | 'limitHits') => (a?.[k] ?? 0) + (b?.[k] ?? 0)
    return {
      day, requests: sum('requests'), s4xx: sum('s4xx'), s5xx: sum('s5xx'),
      // Two percentiles can't be added up: the one of the server that did more that day.
      p95ms: ((a?.requests ?? 0) >= (b?.requests ?? 0) ? a?.p95ms : b?.p95ms) ?? null,
      errors: sum('errors'), warnings: sum('warnings'), browserErrors: sum('browserErrors'), limitHits: sum('limitHits'),
      containerSec: a?.containerSec ?? 0, cloudRunSec: b?.billableSec ?? 0,
    }
  })
  const latestErrors = [...(own?.latestErrors ?? []), ...(google?.latestErrors ?? [])].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 12)
  return { daily, latestErrors, logsTruncated: google?.logsTruncated ?? false }
}
