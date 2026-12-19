// SPDX-License-Identifier: GPL-3.0-or-later
// The backend on Google Cloud Run: requests, server errors, response times, instances, logged
// errors and warnings, and how much the Google APIs behind the AI readers were called. Signs in
// as a service account with Monitoring Viewer and Logs Viewer only (README.md, step 3).
import type { Env } from '../env'
import { bump, dayOf, lastDays, top } from '../util'

interface SaKey {
  client_email: string
  private_key: string
  token_uri?: string
}

let cached: { token: string; until: number } | null = null

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b)
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function token(env: Env): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token
  const sa = JSON.parse(env.GCP_SA_KEY as string) as SaKey
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/monitoring.read https://www.googleapis.com/auth/logging.read',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`))
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }),
  })
  const body = (await r.json()) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!body.access_token) throw new Error(`Google sign-in failed: ${body.error_description ?? r.status}`)
  cached = { token: body.access_token, until: Date.now() + ((body.expires_in ?? 3600) - 300) * 1000 }
  return body.access_token
}

interface Series {
  metric: { labels?: Record<string, string> }
  resource: { labels?: Record<string, string> }
  points: Array<{ interval: { endTime: string }; value: { int64Value?: string; doubleValue?: number } }>
}

async function series(env: Env, tok: string, filter: string, days: number, aligner: string, reducer?: string, groupBy?: string[]): Promise<Series[]> {
  const end = new Date()
  const start = new Date(end.getTime() - days * 86400_000)
  const q = new URLSearchParams({
    filter,
    'interval.startTime': start.toISOString(),
    'interval.endTime': end.toISOString(),
    'aggregation.alignmentPeriod': '86400s',
    'aggregation.perSeriesAligner': aligner,
  })
  if (reducer) q.set('aggregation.crossSeriesReducer', reducer)
  for (const g of groupBy ?? []) q.append('aggregation.groupByFields', g)
  const r = await fetch(`https://monitoring.googleapis.com/v3/projects/${env.GCP_PROJECT_ID}/timeSeries?${q}`, {
    headers: { Authorization: `Bearer ${tok}` },
  })
  const body = (await r.json()) as { timeSeries?: Series[]; error?: { message: string } }
  if (!r.ok) throw new Error(`Cloud Monitoring: ${body.error?.message ?? r.status}`)
  return body.timeSeries ?? []
}

const num = (v: { int64Value?: string; doubleValue?: number }) => Number(v.int64Value ?? v.doubleValue ?? 0)
// A point aligned over a day ends at the day's end; the day it covers is the one before.
const pointDay = (end: string) => dayOf(new Date(end).getTime() - 1000)

interface LogEntry {
  timestamp: string
  severity: string
  textPayload?: string
  jsonPayload?: { message?: string }
}

/** What a log line is about, from the tags the backend writes (docs/deploy.md, Alerts). */
export function classify(e: LogEntry): string {
  const text = e.textPayload ?? e.jsonPayload?.message ?? ''
  if (text.includes('CLIENT_ERROR')) return 'browser'
  if (text.includes('DAILY_LIMIT_REACHED')) return 'limit'
  if (text.includes('READ_NO_ACCESS')) return 'paywall'
  return e.severity === 'WARNING' ? 'warning' : 'error'
}

async function logs(env: Env, tok: string, days: number) {
  const since = new Date(Date.now() - Math.min(days, 30) * 86400_000).toISOString()
  const filter = `resource.type="cloud_run_revision" AND resource.labels.service_name="${env.GCP_RUN_SERVICE}" AND severity>=WARNING AND timestamp>="${since}"`
  const entries: LogEntry[] = []
  let pageToken: string | undefined
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://logging.googleapis.com/v2/entries:list', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ resourceNames: [`projects/${env.GCP_PROJECT_ID}`], filter, orderBy: 'timestamp desc', pageSize: 1000, pageToken }),
    })
    const body = (await r.json()) as { entries?: LogEntry[]; nextPageToken?: string; error?: { message: string } }
    if (!r.ok) throw new Error(`Cloud Logging: ${body.error?.message ?? r.status}`)
    entries.push(...(body.entries ?? []))
    pageToken = body.nextPageToken
    if (!pageToken) break
  }
  return { entries, truncated: Boolean(pageToken) }
}

export async function gcpStats(env: Env, days: number) {
  const tok = await token(env)
  const run = `resource.type="cloud_run_revision" AND resource.labels.service_name="${env.GCP_RUN_SERVICE}"`
  const [requests, latency, instances, billable, apis, log] = await Promise.all([
    series(env, tok, `metric.type="run.googleapis.com/request_count" AND ${run}`, days, 'ALIGN_SUM', 'REDUCE_SUM', ['metric.labels.response_code_class']),
    series(env, tok, `metric.type="run.googleapis.com/request_latencies" AND ${run}`, days, 'ALIGN_PERCENTILE_95', 'REDUCE_MEAN'),
    series(env, tok, `metric.type="run.googleapis.com/container/instance_count" AND ${run}`, days, 'ALIGN_MAX', 'REDUCE_MAX'),
    series(env, tok, `metric.type="run.googleapis.com/container/billable_instance_time" AND ${run}`, days, 'ALIGN_SUM', 'REDUCE_SUM'),
    // Calls this project made to Google APIs (Gemini, Vision...), by API.
    series(env, tok, 'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.type="consumed_api"', days, 'ALIGN_SUM', 'REDUCE_SUM', ['resource.labels.service']),
    logs(env, tok, days),
  ])

  const daily = new Map(lastDays(days).map((d) => [d, { day: d, requests: 0, s4xx: 0, s5xx: 0, p95ms: null as number | null, maxInstances: 0, billableSec: 0, errors: 0, warnings: 0, browserErrors: 0, limitHits: 0 }]))
  for (const s of requests) {
    const cls = s.metric.labels?.response_code_class ?? ''
    for (const p of s.points) {
      const row = daily.get(pointDay(p.interval.endTime))
      if (!row) continue
      row.requests += num(p.value)
      if (cls === '5xx') row.s5xx += num(p.value)
      if (cls === '4xx') row.s4xx += num(p.value)
    }
  }
  for (const p of latency[0]?.points ?? []) {
    const row = daily.get(pointDay(p.interval.endTime))
    if (row) row.p95ms = Math.round(num(p.value))
  }
  for (const p of instances[0]?.points ?? []) {
    const row = daily.get(pointDay(p.interval.endTime))
    if (row) row.maxInstances = num(p.value)
  }
  for (const p of billable[0]?.points ?? []) {
    const row = daily.get(pointDay(p.interval.endTime))
    if (row) row.billableSec = Math.round(num(p.value))
  }
  const apiCalls: Record<string, number> = {}
  for (const s of apis) {
    const name = (s.resource.labels?.service ?? '?').replace('.googleapis.com', '')
    for (const p of s.points) bump(apiCalls, name, num(p.value))
  }

  const latest: Array<{ at: string; kind: string; text: string }> = []
  const kinds: Record<string, number> = {}
  for (const e of log.entries) {
    const kind = classify(e)
    bump(kinds, kind)
    const row = daily.get(dayOf(e.timestamp))
    if (row) {
      if (kind === 'browser') row.browserErrors++
      else if (kind === 'limit') row.limitHits++
      else if (kind === 'warning' || kind === 'paywall') row.warnings++
      else row.errors++
    }
    if ((kind === 'error' || kind === 'browser') && latest.length < 12) {
      const text = (e.textPayload ?? e.jsonPayload?.message ?? '').split('\n')[0].slice(0, 240)
      latest.push({ at: e.timestamp, kind, text })
    }
  }

  return { daily: [...daily.values()], apiCalls: top(apiCalls, 8), logKinds: kinds, latestErrors: latest, logsTruncated: log.truncated }
}
