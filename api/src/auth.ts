// SPDX-License-Identifier: GPL-3.0-or-later
// Who is calling: checks the Supabase access token, with the same rules as backend/app/auth.py.
// Tokens signed with ES256 or RS256 are checked here against the project's public keys. Any other
// is checked by asking Supabase Auth.
import type { Env } from './env'

type Jwk = JsonWebKey & { kid?: string }
type Config = Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>
export interface User {
  id: string
  token: string
}

const KEYS_TTL_MS = 600_000
const REFRESH_MS = 30_000 // an unknown key id fetches the keys again, at most this often
const LEEWAY_S = 30
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
let cache: { at: number; keys: Jwk[] } | null = null

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const decode = (s: string) => JSON.parse(new TextDecoder().decode(bytes(s))) as Record<string, unknown>
const base = (env: Config) => env.SUPABASE_URL.replace(/\/+$/, '')

async function keyFor(kid: unknown, env: Config): Promise<Jwk | undefined> {
  const find = () => cache?.keys.find((k) => k.kid === kid)
  const age = cache ? Date.now() - cache.at : Infinity
  if (age < KEYS_TTL_MS && (find() || age < REFRESH_MS)) return find()
  const r = await fetch(`${base(env)}/auth/v1/.well-known/jwks.json`)
  if (r.ok) cache = { at: Date.now(), keys: ((await r.json()) as { keys: Jwk[] }).keys }
  return find()
}

const ALGORITHMS = {
  ES256: { key: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, sign: { name: 'RSASSA-PKCS1-v1_5' } },
} as const

/** The signed-in reader, or null when the request must be refused. */
export async function signedIn(req: Request, env: Config): Promise<User | null> {
  const token = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const [h, p, s] = token?.split('.') ?? []
  if (!token || !h || !p || !s) return null
  try {
    const { alg, kid } = decode(h)
    if (alg !== 'ES256' && alg !== 'RS256') return await askSupabase(token, env)
    const jwk = await keyFor(kid, env)
    if (!jwk || (jwk.alg && jwk.alg !== alg)) return null
    const how = ALGORITHMS[alg]
    const key = await crypto.subtle.importKey('jwk', jwk, how.key, false, ['verify'])
    if (!(await crypto.subtle.verify(how.sign, key, bytes(s), new TextEncoder().encode(`${h}.${p}`)))) return null
    const c = decode(p)
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud]
    const ok =
      typeof c.exp === 'number' &&
      c.exp + LEEWAY_S > Date.now() / 1000 &&
      c.iss === `${base(env)}/auth/v1` &&
      aud.includes('authenticated') &&
      c.role === 'authenticated' &&
      c.is_anonymous !== true &&
      typeof c.sub === 'string' &&
      UUID.test(c.sub)
    return ok ? { id: c.sub as string, token } : null
  } catch {
    return null
  }
}

async function askSupabase(token: string, env: Config): Promise<User | null> {
  const r = await fetch(`${base(env)}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  })
  if (!r.ok) return null
  const u = (await r.json()) as { id?: string; is_anonymous?: boolean }
  return u.id && UUID.test(u.id) && !u.is_anonymous ? { id: u.id, token } : null
}

/** For tests. */
export function resetKeys() {
  cache = null
}
