// SPDX-License-Identifier: GPL-3.0-or-later
// Enough of R2, Supabase and the Workers runtime to test the Worker in Node.
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import type { Env } from '../src/env'

export const URL_ = 'https://proj.supabase.co'
export const SITE = 'https://playchessbooks.site'
export const ANA = '11111111-1111-4111-8111-111111111111'
export const BOB = '22222222-2222-4222-8222-222222222222'
export const SECRET = 'sb_secret_test'

const b64 = (x: ArrayBuffer | string) => Buffer.from(x as string).toString('base64url')
const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
const other = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
const jwk = { ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'k1', alg: 'ES256' }

export async function token(sub: string, claims: Record<string, unknown> = {}, forged = false): Promise<string> {
  const body = {
    sub, iss: `${URL_}/auth/v1`, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600, ...claims,
  }
  const head = `${b64(JSON.stringify({ alg: 'ES256', kid: 'k1' }))}.${b64(JSON.stringify(body))}`
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, (forged ? other : pair).privateKey, Buffer.from(head))
  return `${head}.${b64(sig)}`
}

interface Stored {
  data: Uint8Array<ArrayBuffer>
  meta: Record<string, string>
}
export const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const md5 = (d: Uint8Array) => createHash('md5').update(d).digest()

export function fakeR2() {
  const files = new Map<string, Stored>()
  /** Set to change bytes on their way in, like a broken copy. */
  const state = { corrupt: false }
  const info = (key: string, f: Stored) => ({
    key, size: f.data.length, uploaded: new Date('2026-12-30T00:00:00Z'), customMetadata: f.meta,
    checksums: { md5: new Uint8Array(md5(f.data)).buffer },
  })
  const bucket = {
    async put(key: string, body: ReadableStream | ArrayBuffer, o: { customMetadata?: Record<string, string>; sha256?: string }) {
      const data = new Uint8Array(await new Response(body).arrayBuffer())
      if (state.corrupt) data[0] ^= 1
      if (o.sha256 && o.sha256 !== hex(createHash('sha256').update(data).digest())) throw new Error('put: the SHA-256 does not match')
      files.set(key, { data, meta: o.customMetadata ?? {} })
      return info(key, files.get(key)!)
    },
    async get(key: string) {
      const f = files.get(key)
      return f ? { ...info(key, f), body: new Response(f.data).body } : null
    },
    head: async (key: string) => (files.has(key) ? info(key, files.get(key)!) : null),
    delete: async (key: string) => void files.delete(key),
    list: async ({ prefix = '' }: { prefix?: string }) => ({
      objects: [...files].filter(([k]) => k.startsWith(prefix)).map(([k, f]) => info(k, f)),
      truncated: false,
    }),
  }
  return { bucket: bucket as unknown as R2Bucket, files, state }
}

/** Supabase Storage with its row-level rules: a reader's token opens only their own folder. */
export function fakeSupabase() {
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  const calls: string[] = []
  const who = (h: Headers) => {
    if (h.get('apikey') === SECRET && !h.has('Authorization')) return '*'
    const p = h.get('Authorization')?.split('.')[1]
    return p ? (JSON.parse(Buffer.from(p, 'base64url').toString()) as { sub: string }).sub : ''
  }
  const may = (me: string, key: string) => me === '*' || key.startsWith(`${me}/`)
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers)
    const path = url.replace(URL_, '')
    calls.push(`${init.method ?? 'GET'} ${path}`)
    if (path === '/auth/v1/.well-known/jwks.json') return Response.json({ keys: [jwk] })
    if (path === '/auth/v1/user') return new Response(null, { status: 401 })
    const me = who(h)
    if (path === '/storage/v1/object/list/book-files') {
      const { prefix } = JSON.parse(init.body as string) as { prefix: string }
      const keys = [...files.keys()].filter((k) => may(me, k))
      if (!prefix) return Response.json([...new Set(keys.map((k) => k.split('/')[0]))].map((name) => ({ id: null, name })))
      return Response.json(
        keys.filter((k) => k.startsWith(`${prefix}/`)).map((k) => ({
          id: k, name: k.split('/')[1], updated_at: '2026-12-20T00:00:00Z', metadata: { size: files.get(k)!.length },
        })),
      )
    }
    const key = path.replace(/^\/storage\/v1\/object\/(authenticated\/)?book-files\/?/, '')
    if (init.method === 'DELETE') {
      for (const k of (JSON.parse(init.body as string) as { prefixes: string[] }).prefixes) if (may(me, k)) files.delete(k)
      return Response.json([])
    }
    const f = may(me, key) ? files.get(key) : undefined
    return f ? new Response(f, { headers: { 'Content-Length': String(f.length) } }) : Response.json({ message: 'Object not found' }, { status: 400 })
  })
  return { files, calls }
}

/** The two streams that only the Workers runtime has. */
export function workersStreams() {
  vi.stubGlobal('FixedLengthStream', class extends TransformStream {
    constructor(_size: number) {
      super()
    }
  })
  class DigestStream extends WritableStream {
    digest: Promise<ArrayBuffer>
    constructor(_name: string) {
      const h = createHash('md5')
      let done!: (b: ArrayBuffer) => void
      const digest = new Promise<ArrayBuffer>((r) => (done = r))
      super({ write: (c: Uint8Array) => void h.update(c), close: () => done(new Uint8Array(h.digest()).buffer) })
      this.digest = digest
    }
  }
  Object.defineProperty(crypto, 'DigestStream', { value: DigestStream, configurable: true })
}

export const envWith = (BOOKS: R2Bucket, extra: Partial<Env> = {}): Env => ({
  BACKEND: {} as DurableObjectNamespace, BOOKS, SUPABASE_URL: URL_, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  LEGACY_FILES: 'true', CORS_ORIGINS: JSON.stringify([SITE]), ...extra,
})
export const pdf = (text: string) => new Uint8Array(Buffer.from(`%PDF ${text}`))
