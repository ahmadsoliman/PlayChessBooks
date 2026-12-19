// SPDX-License-Identifier: GPL-3.0-or-later
// Traffic, real-visitor analytics and Core Web Vitals from Cloudflare's GraphQL Analytics API.
// Needs an API token with Account Analytics: Read and Zone Analytics: Read (README.md, step 3).
//
// Two kinds of numbers: "requests" counts every request that reached Cloudflare (bots included),
// "visits" comes from Web Analytics, which counts real browsers that loaded a page.
import type { Env } from '../env'
import { bump, cleanPath, dayOf, lastDays, top } from '../util'

async function gql<T>(env: Env, query: string, variables: Record<string, unknown>): Promise<T> {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const body = (await r.json()) as { data: T; errors?: Array<{ message: string }> | null }
  if (!r.ok || body.errors?.length) throw new Error(`Cloudflare: ${body.errors?.[0]?.message ?? r.status}`)
  return body.data
}

const ZONE = `query($z: String!, $d1: Date!, $d2: Date!, $s1: Time!, $e: Time!) {
  viewer { zones(filter: { zoneTag: $z }) {
    days: httpRequests1dGroups(limit: 400, filter: { date_geq: $d1, date_leq: $d2 }, orderBy: [date_ASC]) {
      dimensions { date }
      sum { requests cachedRequests pageViews threats bytes
        responseStatusMap { edgeResponseStatus requests }
        countryMap { clientCountryName requests } }
      uniq { uniques }
    }
    errors: httpRequestsAdaptiveGroups(limit: 10, orderBy: [count_DESC],
      filter: { datetime_geq: $s1, datetime_leq: $e, edgeResponseStatus_geq: 500 }) {
      count dimensions { edgeResponseStatus clientRequestPath }
    }
  } }
}`

const RUM = `query($a: String!, $t: String!, $s: Time!, $e: Time!, $w: String!) {
  viewer { accounts(filter: { accountTag: $a }) {
    byDay: rumPageloadEventsAdaptiveGroups(limit: 400, filter: { datetime_geq: $s, datetime_leq: $e, siteTag: $t }) {
      count sum { visits } dimensions { date }
    }
    detail: rumPageloadEventsAdaptiveGroups(limit: 2000, orderBy: [count_DESC],
      filter: { datetime_geq: $s, datetime_leq: $e, siteTag: $t }) {
      count sum { visits } dimensions { requestPath refererHost countryName deviceType userAgentBrowser }
    }
    vitals: rumWebVitalsEventsAdaptiveGroups(limit: 1, filter: { datetime_geq: $s, datetime_leq: $e, siteTag: $t }) {
      count quantiles { largestContentfulPaintP75 interactionToNextPaintP75 cumulativeLayoutShiftP75 firstContentfulPaintP75 }
    }
    worker: workersInvocationsAdaptive(limit: 400, filter: { datetime_geq: $s, datetime_leq: $e, scriptName: $w }) {
      sum { requests errors } dimensions { date }
    }
  } }
}`

/** Microseconds to milliseconds; the API answers -1 when it has no sample. */
const ms = (us: number) => (us >= 0 ? Math.round(us / 1000) : null)

interface ZoneDay {
  dimensions: { date: string }
  sum: {
    requests: number
    cachedRequests: number
    pageViews: number
    threats: number
    bytes: number
    responseStatusMap: Array<{ edgeResponseStatus: number; requests: number }>
    countryMap: Array<{ clientCountryName: string; requests: number }>
  }
  uniq: { uniques: number }
}

export async function cloudflareStats(env: Env, days: number) {
  const now = new Date()
  const start = new Date(now.getTime() - (days - 1) * 86400_000)
  start.setUTCHours(0, 0, 0, 0)
  const vars = {
    z: env.CF_ZONE_ID,
    a: env.CF_ACCOUNT_ID,
    t: env.CF_RUM_SITE_TAG,
    w: env.CF_WORKER_NAME,
    d1: dayOf(start),
    d2: dayOf(now),
    // Adaptive datasets (Web Analytics, Workers, recent errors) answer at most ~31 days.
    s: new Date(Math.max(start.getTime(), now.getTime() - 31 * 86400_000)).toISOString(),
    s1: new Date(now.getTime() - 86400_000).toISOString(),
    e: now.toISOString(),
  }
  const [zone, rum] = await Promise.all([
    gql<{ viewer: { zones: Array<{ days: ZoneDay[]; errors: Array<{ count: number; dimensions: { edgeResponseStatus: number; clientRequestPath: string } }> }> } }>(env, ZONE, vars),
    gql<{ viewer: { accounts: Array<Record<string, any[]>> } }>(env, RUM, vars),
  ])
  const z = zone.viewer.zones[0] ?? { days: [], errors: [] }
  const acct = rum.viewer.accounts[0] ?? {}

  const byDay = new Map(lastDays(days).map((d) => [d, { day: d, requests: 0, uniques: 0, pageViews: 0, threats: 0, s4xx: 0, s5xx: 0, visits: 0, pageloads: 0, workerErrors: 0 }]))
  const countries: Record<string, number> = {}
  let cached = 0
  let bytes = 0
  for (const d of z.days) {
    const row = byDay.get(d.dimensions.date)
    for (const c of d.sum.countryMap) bump(countries, c.clientCountryName, c.requests)
    cached += d.sum.cachedRequests
    bytes += d.sum.bytes
    if (!row) continue
    row.requests = d.sum.requests
    row.uniques = d.uniq.uniques
    row.pageViews = d.sum.pageViews
    row.threats = d.sum.threats
    for (const s of d.sum.responseStatusMap) {
      if (s.edgeResponseStatus >= 500) row.s5xx += s.requests
      else if (s.edgeResponseStatus >= 400) row.s4xx += s.requests
    }
  }
  for (const r of acct.byDay ?? []) {
    const row = byDay.get(r.dimensions.date)
    if (row) {
      row.visits += r.sum.visits
      row.pageloads += r.count
    }
  }
  for (const r of acct.worker ?? []) {
    const row = byDay.get(r.dimensions.date)
    if (row) row.workerErrors += r.sum.errors
  }

  const pages: Record<string, number> = {}
  const referrers: Record<string, number> = {}
  const visitorCountries: Record<string, number> = {}
  const devices: Record<string, number> = {}
  const browsers: Record<string, number> = {}
  for (const r of acct.detail ?? []) {
    const d = r.dimensions
    bump(pages, cleanPath(d.requestPath), r.count)
    if (r.sum.visits) {
      const host = d.refererHost && !d.refererHost.endsWith('playchessbooks.site') ? d.refererHost : '(direct)'
      bump(referrers, host, r.sum.visits)
      bump(visitorCountries, d.countryName || '?', r.sum.visits)
      bump(devices, d.deviceType || '?', r.sum.visits)
      bump(browsers, d.userAgentBrowser || '?', r.sum.visits)
    }
  }
  const totalRequests = z.days.reduce((s, d) => s + d.sum.requests, 0)
  const v = acct.vitals?.[0]
  return {
    daily: [...byDay.values()],
    totals: {
      requests: totalRequests,
      cacheRatio: totalRequests ? cached / totalRequests : null,
      bytes,
    },
    countries: top(countries, 10),
    serverErrors24h: z.errors.map((e) => ({ status: e.dimensions.edgeResponseStatus, path: cleanPath(e.dimensions.clientRequestPath), count: e.count })),
    visitors: {
      pages: top(pages, 10),
      referrers: top(referrers, 10),
      countries: top(visitorCountries, 10),
      devices: top(devices, 5),
      browsers: top(browsers, 6),
    },
    // Core Web Vitals, 75th percentile; the API gives times in microseconds.
    vitals: v
      ? {
          samples: v.count,
          lcpMs: ms(v.quantiles.largestContentfulPaintP75),
          inpMs: ms(v.quantiles.interactionToNextPaintP75),
          fcpMs: ms(v.quantiles.firstContentfulPaintP75),
          cls: v.quantiles.cumulativeLayoutShiftP75 >= 0 ? v.quantiles.cumulativeLayoutShiftP75 : null,
        }
      : null,
  }
}
