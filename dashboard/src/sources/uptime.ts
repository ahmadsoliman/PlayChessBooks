// SPDX-License-Identifier: GPL-3.0-or-later
// The dashboard's own uptime checks. A cron trigger checks the website every 5 minutes and keeps
// 90 days of results in D1. The API is never called from here: each call wakes a sleeping Cloud
// Run server, which is then billed for up to 15 idle minutes. Its requests and errors come from
// Google Cloud's own numbers (gcp.ts).
import type { Env } from '../env'
import { dayOf, lastDays } from '../util'

export async function check(env: Env, target: 'site', url: string) {
  const t0 = Date.now()
  let status: number | null = null
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'pcb-dashboard-uptime' } })
    status = r.status
    await r.body?.cancel()
  } catch {
    status = null
  }
  const ms = Date.now() - t0
  const ok = status !== null && status < 400 ? 1 : 0
  await env.DB.prepare('insert into checks (target, at, ok, status, ms) values (?, ?, ?, ?, ?)')
    .bind(target, Math.floor(t0 / 1000), ok, status, ms)
    .run()
}

export async function onCron(env: Env, at: Date) {
  const jobs = [check(env, 'site', env.SITE_URL)]
  if (at.getUTCHours() === 3 && at.getUTCMinutes() < 5) {
    jobs.push(env.DB.prepare('delete from checks where at < ?').bind(Math.floor(at.getTime() / 1000) - 90 * 86400).run().then(() => undefined))
  }
  await Promise.all(jobs)
}

interface Row {
  target: string
  day: string
  n: number
  up: number
  avg_ms: number
}

export async function uptimeStats(env: Env, days: number) {
  const since = Math.floor(Date.now() / 1000) - days * 86400
  const [perDay, last, downs] = await Promise.all([
    env.DB.prepare(
      `select target, date(at, 'unixepoch') as day, count(*) as n, sum(ok) as up, round(avg(case when ok = 1 then ms end)) as avg_ms
       from checks where target = 'site' and at >= ? group by target, day`,
    )
      .bind(since)
      .all<Row>(),
    env.DB.prepare(`select target, max(at) as at, ok, status, ms from checks where target = 'site' group by target`).all<{ target: string; at: number; ok: number; status: number | null; ms: number }>(),
    env.DB.prepare(`select target, at, status from checks where target = 'site' and ok = 0 and at >= ? order by at desc limit 20`).bind(since).all<{ target: string; at: number; status: number | null }>(),
  ])
  const days_ = lastDays(days)
  const out: Record<string, { daily: Array<{ day: string; pct: number | null; ms: number | null }>; pct: number | null; checks: number }> = {}
  for (const target of ['site']) {
    const rows = perDay.results.filter((r) => r.target === target)
    const n = rows.reduce((s, r) => s + r.n, 0)
    const up = rows.reduce((s, r) => s + r.up, 0)
    out[target] = {
      checks: n,
      pct: n ? up / n : null,
      daily: days_.map((d) => {
        const r = rows.find((x) => x.day === d)
        return { day: d, pct: r ? r.up / r.n : null, ms: r?.avg_ms ?? null }
      }),
    }
  }
  return {
    ...out,
    last: Object.fromEntries(last.results.map((r) => [r.target, { at: new Date(r.at * 1000).toISOString(), ok: !!r.ok, status: r.status, ms: r.ms }])),
    failures: downs.results.map((r) => ({ target: r.target, at: new Date(r.at * 1000).toISOString(), status: r.status })),
    today: dayOf(Date.now()),
  }
}
