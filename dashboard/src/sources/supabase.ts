// SPDX-License-Identifier: GPL-3.0-or-later
// Accounts, lessons, free tier, subscriptions and AI usage from the database, through the
// read-only public.dashboard_stats() function (supabase/migrations/*_dashboard_stats.sql). It
// answers aggregates only.
import { getJson, type Env } from '../env'

export type SupabaseStats = Record<string, unknown> & { daily: Array<Record<string, number | string>> }

export function supabaseStats(env: Env, days: number): Promise<SupabaseStats> {
  const key = env.SUPABASE_SECRET_KEY as string
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' }
  // A legacy service_role key is a JWT and goes in Authorization too; a new sb_secret_ key doesn't.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`
  return getJson<SupabaseStats>(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/dashboard_stats`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_days: days }),
  })
}
