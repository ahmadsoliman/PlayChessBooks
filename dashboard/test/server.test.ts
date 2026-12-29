// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { sendAlerts } from '../src/alerts'
import type { Env } from '../src/env'
import { forget, p95, readTrace, record, serverStats, step, together, type Trace } from '../src/sources/server'

/** D1 on Node's own SQLite, with the real tables. */
function fakeD1() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('schema.sql', 'utf8'))
  const prepare = (sql: string, args: unknown[] = []) => {
    const all = async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) })
    return { bind: (...a: unknown[]) => prepare(sql, a), all, run: all }
  }
  const batch = async (list: Array<{ all(): Promise<unknown> }>) => {
    const out = []
    for (const s of list) out.push(await s.all())
    return out
  }
  return { prepare, batch }
}
const T = Date.parse('2026-12-30T13:00:00Z')
const at = (minutes: number) => new Date(T + minutes * 60_000)
const trace = (over: Partial<Trace> & { status?: number; path?: string; method?: string } = {}): Trace => ({
  event: {
    request: { method: over.method ?? 'POST', url: `https://api.test${over.path ?? '/api/v1/extract'}?x=secret` },
    response: { status: over.status ?? 202 },
  },
  eventTimestamp: T, executionModel: 'stateless', outcome: 'ok', wallTime: 100, logs: [], exceptions: [], ...over,
})
const log = (level: string, message: string) => ({ level, message: [message], timestamp: T })
function setup(extra: Partial<Env> = {}) {
  const mails: Array<{ from: string; to: string; subject: string; text: string }> = []
  const env = {
    DB: fakeD1(), ADMIN_EMAILS: 'owner@example.com, other@example.com', ALERT_FROM: 'alerts@example.com',
    EMAIL: { send: async (m: (typeof mails)[number]) => void mails.push(m) }, ...extra,
  } as unknown as Env
  return { env, mails }
}

describe('readTrace', () => {
  it('counts a request once, though the Worker and the container’s part both report it', () => {
    expect(readTrace(trace()).hit).toEqual({ day: '2026-12-30', status: 202, ms: 100 })
    expect(readTrace(trace({ executionModel: 'durableObject', status: 503 }))).toEqual({ hit: null, events: [] })
  })
  it('leaves out bots and preflights', () => {
    expect(readTrace(trace({ path: '/wp-login.php', status: 404 })).hit).toBeNull()
    expect(readTrace(trace({ method: 'OPTIONS' })).hit).toBeNull()
    expect(readTrace(trace({ method: 'GET', path: '/api/v1/health', status: 200, wallTime: 15_000 })).hit).toBeNull()
  })
  it('names a failed request without its ids and query', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(readTrace(trace({ method: 'GET', path: `/api/v1/jobs/${id}`, status: 503 })).events).toEqual([
      { at: T, kind: 'failed', text: '503 GET /api/v1/jobs/:id' },
    ])
  })
  it('sorts the backend’s log lines, and skips the ordinary ones', () => {
    const logs = [
      log('error', 'ERROR app.jobs: job 1 failed'), log('error', 'ERROR app.api.routes: CLIENT_ERROR kind=error'),
      log('warn', 'WARNING app: DAILY_LIMIT_REACHED reader=gemini'), log('warn', 'WARNING app: slow'), log('log', 'BACKEND_STARTED ms=3'),
    ]
    expect(readTrace(trace({ logs })).events.map((e) => e.kind)).toEqual(['error', 'browser', 'limit', 'warning'])
  })
  it('counts a crash as a failed request, and a reader who left as nothing', () => {
    const crash = trace({ outcome: 'exception', exceptions: [{ name: 'Error', message: 'boom', timestamp: T }] })
    crash.event!.response = undefined
    expect(readTrace(crash).events.map((e) => e.text)).toEqual(['500 POST /api/v1/extract', 'Error: boom'])
    const left = trace({ outcome: 'canceled' })
    left.event!.response = undefined
    expect(readTrace(left).events).toEqual([])
  })
})

describe('the backend’s numbers', () => {
  it('come out per day, with a 95th percentile at most 10% off', async () => {
    const { env } = setup()
    const slow = Array.from({ length: 6 }, () => trace({ wallTime: 5000 }))
    await record(env, [...Array.from({ length: 94 }, () => trace()), ...slow, trace({ status: 503, logs: [log('error', 'ERROR app: x')] })])
    vi.useFakeTimers({ now: T, toFake: ['Date'] })
    const s = await serverStats(env, 7)
    vi.useRealTimers()
    const today = s.daily[6]
    expect(today).toMatchObject({ day: '2026-12-30', requests: 101, s5xx: 1, errors: 1, warnings: 0 })
    expect(today.p95ms! >= 5000 && today.p95ms! <= 5500).toBe(true)
    expect(s.latestErrors.map((e) => e.kind).sort()).toEqual(['error', 'failed'])
    expect(s.daily[0]).toMatchObject({ requests: 0, p95ms: null })
  })
  it('keep log lines for 30 days and counts for 90', async () => {
    const { env } = setup()
    await record(env, [trace({ status: 500 })])
    await forget(env, at(29 * 24 * 60))
    expect((await env.DB.prepare('select text from server_events').all()).results).toEqual([{ text: '500 POST /api/v1/extract' }])
    await forget(env, at(31 * 24 * 60))
    expect((await env.DB.prepare('select kind, text from server_events').all()).results).toEqual([{ kind: 'failed', text: '' }])
    await forget(env, at(91 * 24 * 60))
    for (const t of ['server_days', 'server_times', 'server_events']) {
      expect((await env.DB.prepare(`select * from ${t}`).all()).results).toEqual([])
    }
  })
  it('steps and percentiles hold at the edges', () => {
    expect([step(0), step(1), p95([])]).toEqual([1, 1, null])
    expect(p95([{ ms: 100, n: 95 }, { ms: 900, n: 5 }])).toBe(100)
  })
  it('add up over both hosts', () => {
    const base = { s4xx: 0, s5xx: 1, errors: 0, warnings: 2, browserErrors: 0, limitHits: 0 }
    const own = { daily: [{ ...base, day: 'd', requests: 5, p95ms: 100, containerSec: 60, cloudRunSec: 0 }], latestErrors: [{ at: '2', kind: 'error', text: 'b' }], problem: null }
    const google = { daily: [{ ...base, day: 'd', requests: 50, p95ms: 900, maxInstances: 1, billableSec: 30 }], latestErrors: [{ at: '3', kind: 'error', text: 'c' }], logsTruncated: false }
    const t = together(['d'], own, google)
    expect(t.daily[0]).toMatchObject({ requests: 55, s5xx: 2, warnings: 4, p95ms: 900, containerSec: 60, cloudRunSec: 30 })
    expect(t.latestErrors.map((e) => e.text)).toEqual(['c', 'b'])
    expect(together(['d'], own, null).daily[0].p95ms).toBe(100)
    expect(together(['d'], null, null).daily[0].requests).toBe(0)
  })
})

describe('the alert emails', () => {
  const failed = (n: number) => Array.from({ length: n }, () => trace({ status: 503 }))

  it('says what failed, once, to the owner', async () => {
    const { env, mails } = setup()
    await record(env, [...failed(7), trace({ logs: [log('error', 'ERROR app.jobs: job 1 failed'), log('warn', 'WARNING app: slow')] })])
    await sendAlerts(env, at(5))
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ from: 'alerts@example.com', to: 'owner@example.com', subject: 'PlayChessBooks: 7 failed requests, 1 backend error' })
    expect(mails[0].text).toContain('2026-12-30 13:00 UTC\n503 POST /api/v1/extract')
    expect(mails[0].text).toContain('and 2 before these.')
    expect(mails[0].text).toContain('ERROR app.jobs: job 1 failed')
    expect(mails[0].text).not.toContain('slow')
    await sendAlerts(env, at(120))
    expect(mails).toHaveLength(1)
  })
  it('waits between two emails of a kind, and then tells what came in between', async () => {
    const { env, mails } = setup()
    await record(env, failed(1))
    await sendAlerts(env, at(5))
    await record(env, failed(2))
    await sendAlerts(env, at(10))
    expect(mails).toHaveLength(1)
    await record(env, [trace({ logs: [log('error', 'CLIENT_ERROR boom')] })])
    await sendAlerts(env, at(15))
    expect(mails[1].subject).toBe('PlayChessBooks: 1 browser error')
    await sendAlerts(env, at(35))
    expect(mails[2].subject).toBe('PlayChessBooks: 2 failed requests')
  })
  it('tries again when an email did not go out', async () => {
    const { env, mails } = setup()
    await record(env, failed(1))
    const down = { ...env, EMAIL: { send: async () => Promise.reject(new Error('no')) } } as Env
    await expect(sendAlerts(down, at(5))).rejects.toThrow('no')
    await sendAlerts(env, at(10))
    expect(mails).toHaveLength(1)
  })
  it('is quiet when nothing happened, and until it is set up', async () => {
    const { env, mails } = setup()
    await sendAlerts(env, at(0))
    await record(env, failed(1))
    await sendAlerts({ ...env, ALERT_FROM: undefined }, at(5))
    expect(mails).toEqual([])
  })
})
