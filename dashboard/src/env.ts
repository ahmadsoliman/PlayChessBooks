// SPDX-License-Identifier: GPL-3.0-or-later
export interface Env {
  DB: D1Database
  SITE_URL: string
  SUPABASE_URL: string
  SUPABASE_SECRET_KEY?: string
  PADDLE_ENV: string
  PADDLE_API_KEY?: string
  CF_ACCOUNT_ID: string
  CF_ZONE_ID: string
  CF_WORKER_NAME: string
  CF_RUM_SITE_TAG: string
  CF_API_TOKEN?: string
  GCP_PROJECT_ID: string
  GCP_RUN_SERVICE: string
  GCP_SA_KEY?: string
  ACCESS_TEAM_DOMAIN: string
  ACCESS_AUD: string
  ADMIN_EMAILS: string
  /** Sends the alert emails (alerts.ts), from ALERT_FROM to the first of ADMIN_EMAILS. */
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> }
  ALERT_FROM?: string
}

/** One data source's answer: its data, or why it is missing. The page shows each on its own. */
export type Part<T> = { ok: true; data: T } | { ok: false; error: string; setup?: boolean }

export async function part<T>(name: string, needs: unknown[], run: () => Promise<T>): Promise<Part<T>> {
  if (needs.some((n) => !n)) return { ok: false, setup: true, error: `${name} is not set up yet` }
  try {
    return { ok: true, data: await run() }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, init)
  const text = await r.text()
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text) as T
}
