// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { checkAccess, resetCerts } from '../src/access'
import type { Env } from '../src/env'

const TEAM = 'example.cloudflareaccess.com'
const AUD = 'aud-tag'
const b64 = (b: ArrayBuffer | string) =>
  Buffer.from(typeof b === 'string' ? b : new Uint8Array(b)).toString('base64url')

let keys: CryptoKeyPair
let jwk: JsonWebKey
beforeAll(async () => {
  keys = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey
})
beforeEach(() => resetCerts())

async function token(claims: Record<string, unknown>, kid = 'k1') {
  const h = b64(JSON.stringify({ alg: 'RS256', kid }))
  const p = b64(JSON.stringify(claims))
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${h}.${p}`))
  return `${h}.${p}.${b64(sig)}`
}
const env = (over: Partial<Env> = {}) => ({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_EMAILS: 'me@example.com', ...over }) as Env
const fetcher = (async () => new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1' }] }))) as unknown as typeof fetch
const good = () => ({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, email: 'me@example.com' })
const req = (t?: string) => new Request('https://dash.example/', { headers: t ? { 'Cf-Access-Jwt-Assertion': t } : {} })

describe('checkAccess', () => {
  it('lets in a valid token for an allowed email', async () => {
    expect(await checkAccess(req(await token(good())), env(), fetcher)).toEqual({ email: 'me@example.com' })
  })
  it('is closed when Access is not configured', async () => {
    expect(await checkAccess(req(await token(good())), env({ ACCESS_AUD: '' }), fetcher)).toBeNull()
  })
  it('refuses a missing token', async () => {
    expect(await checkAccess(req(), env(), fetcher)).toBeNull()
  })
  it('refuses the wrong audience, issuer, an expired token or another email', async () => {
    for (const claims of [
      { ...good(), aud: ['other'] },
      { ...good(), iss: 'https://evil.cloudflareaccess.com' },
      { ...good(), exp: Math.floor(Date.now() / 1000) - 10 },
      { ...good(), email: 'someone@example.com' },
    ]) {
      expect(await checkAccess(req(await token(claims)), env(), fetcher)).toBeNull()
    }
  })
  it('refuses a token with a changed payload', async () => {
    const [h, , s] = (await token(good())).split('.')
    const forged = `${h}.${b64(JSON.stringify({ ...good(), email: 'me@example.com', extra: 1 }))}.${s}`
    expect(await checkAccess(req(forged), env(), fetcher)).toBeNull()
  })
  it('refuses an unknown key id', async () => {
    expect(await checkAccess(req(await token(good(), 'k2')), env(), fetcher)).toBeNull()
  })
})
