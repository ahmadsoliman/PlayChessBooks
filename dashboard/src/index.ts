// SPDX-License-Identifier: GPL-3.0-or-later
// The owner's metrics dashboard for PlayChessBooks (README.md).
//   GET /                 the page
//   GET /api/metrics?days the numbers, as JSON (7 to 90 days)
// Every request needs a valid Cloudflare Access token for an allowed email; otherwise 403.
import { checkAccess } from './access'
import { part, type Env } from './env'
import { page } from './page'
import { cloudflareStats } from './sources/cloudflare'
import { gcpStats } from './sources/gcp'
import { paddleStats } from './sources/paddle'
import { supabaseStats } from './sources/supabase'
import { onCron, uptimeStats } from './sources/uptime'

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'nonce-{{NONCE}}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}

const headers = (nonce = 'none') => ({
  ...SECURITY_HEADERS,
  'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace('{{NONCE}}', nonce),
})

const memo = new Map<number, { at: number; body: string }>()
const FRESH_MS = 120_000

export async function metrics(env: Env, days: number) {
  const [db, paddle, cloudflare, gcp, uptime] = await Promise.all([
    part('Supabase', [env.SUPABASE_SECRET_KEY], () => supabaseStats(env, days)),
    part('Paddle', [env.PADDLE_API_KEY], () => paddleStats(env, days)),
    part('Cloudflare', [env.CF_API_TOKEN], () => cloudflareStats(env, days)),
    part('Google Cloud', [env.GCP_SA_KEY], () => gcpStats(env, days)),
    part('Uptime', [env.DB], () => uptimeStats(env, days)),
  ])
  return { generatedAt: new Date().toISOString(), days, db, paddle, cloudflare, gcp, uptime }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const viewer = await checkAccess(req, env)
    if (!viewer) return new Response('Forbidden', { status: 403, headers: headers() })
    const url = new URL(req.url)
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: headers() })

    if (url.pathname === '/') {
      const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
      return new Response(page(viewer.email, nonce), { headers: { ...headers(nonce), 'Content-Type': 'text/html; charset=utf-8' } })
    }
    if (url.pathname === '/api/metrics') {
      const days = Math.min(90, Math.max(7, Number(url.searchParams.get('days')) || 30))
      const hit = memo.get(days)
      let body = hit && Date.now() - hit.at < FRESH_MS && url.searchParams.get('fresh') !== '1' ? hit.body : null
      if (!body) {
        body = JSON.stringify(await metrics(env, days))
        memo.set(days, { at: Date.now(), body })
      }
      return new Response(body, { headers: { ...headers(), 'Content-Type': 'application/json' } })
    }
    return new Response('Not found', { status: 404, headers: headers() })
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(onCron(env, new Date(event.scheduledTime)))
  },
} satisfies ExportedHandler<Env>
