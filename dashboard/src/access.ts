// SPDX-License-Identifier: GPL-3.0-or-later
// Checks the Cloudflare Access token on every request, so the dashboard stays closed even if
// the Access application is removed or the Worker gets another address. No token, a bad
// signature, the wrong audience or an expired token: 403.
import type { Env } from './env'

type Jwk = JsonWebKey & { kid: string }
let certs: { at: number; keys: Jwk[] } | null = null

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const decode = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)))

async function keys(team: string, fetcher: typeof fetch): Promise<Jwk[]> {
  if (certs && Date.now() - certs.at < 3600_000) return certs.keys
  const r = await fetcher(`https://${team}/cdn-cgi/access/certs`)
  if (!r.ok) throw new Error('certs')
  certs = { at: Date.now(), keys: ((await r.json()) as { keys: Jwk[] }).keys }
  return certs.keys
}

export interface Viewer {
  email: string
}

/** The signed-in viewer, or null when the request must be refused. */
export async function checkAccess(req: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Viewer | null> {
  const team = env.ACCESS_TEAM_DOMAIN?.trim()
  const aud = env.ACCESS_AUD?.trim()
  if (!team || !aud) return null // not configured: closed
  const token = req.headers.get('Cf-Access-Jwt-Assertion')
  if (!token) return null
  const [h, p, s] = token.split('.')
  if (!h || !p || !s) return null
  try {
    const header = decode(h) as { alg: string; kid: string }
    const claims = decode(p) as { aud: string | string[]; exp: number; nbf?: number; iss: string; email?: string }
    if (header.alg !== 'RS256') return null
    const now = Math.floor(Date.now() / 1000)
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (!auds.includes(aud) || claims.exp < now || (claims.nbf && claims.nbf > now + 60)) return null
    if (claims.iss !== `https://${team}`) return null
    const jwk = (await keys(team, fetcher)).find((k) => k.kid === header.kid)
    if (!jwk) return null
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`))
    if (!valid || !claims.email) return null
    const allowed = env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    if (allowed.length && !allowed.includes(claims.email.toLowerCase())) return null
    return { email: claims.email }
  } catch {
    return null
  }
}

/** For tests. */
export function resetCerts() {
  certs = null
}
