// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { handle, type BackendStub } from '../src/handle'
import { Server, settingsFor, type Container } from '../src/server'
import { copyOldFiles } from '../src/copy'
import { SITE, envWith, fakeR2 } from './fakes'

function fakeContainer(over: { image?: string; healthyAfter?: number; dies?: boolean } = {}) {
  const log: string[] = []
  const seen: Request[] = []
  let running = false
  let asked = 0
  const c = {
    get running() {
      return running
    },
    images: { backend: over.image ?? 'image@1' },
    start: (o: { image: string }) => {
      log.push(`start ${o.image}`)
      running = true
      asked = 0
    },
    setInactivityTimeout: async (ms: number) => void log.push(`timeout ${ms}`),
    signal: () => {
      log.push('signal')
      running = false
    },
    destroy: async () => void (running = false),
    getTcpPort: () => ({
      fetch: async (r: Request | string) => {
        if (!running) throw new Error('not running')
        if (typeof r === 'string') {
          if (over.dies) running = false
          if (asked++ < (over.healthyAfter ?? 0)) throw new Error('not listening')
          return Response.json({ status: 'ok' })
        }
        seen.push(r)
        return new Response(`${r.method} ${new URL(r.url).pathname}`)
      },
    }),
  }
  return { c: c as unknown as Container, log, seen, sleep: () => void (running = false), images: c.images }
}
function notes() {
  const m = new Map<string, string>()
  return { get: async (k: string) => m.get(k), put: async (k: string, v: string) => void m.set(k, v), m }
}
const ask = (headers: Record<string, string> = {}) => new Request('https://api.test/api/v1/styles', { headers })

describe('the backend’s container', () => {
  it('starts once for requests that come together, and again after it slept', async () => {
    const f = fakeContainer({ healthyAfter: 2 })
    const s = new Server(f.c, notes(), {}, 1)
    const got = await Promise.all([s.fetch(ask()), s.fetch(ask()), s.fetch(ask())])
    expect(got.map((r) => r.status)).toEqual([200, 200, 200])
    f.sleep()
    await Promise.all([s.fetch(ask()), s.fetch(ask())])
    expect(f.log.filter((l) => l.startsWith('start'))).toHaveLength(2)
  })

  it('keeps a running container when the Durable Object restarts, and replaces it after a deploy', async () => {
    const f = fakeContainer()
    const n = notes()
    await new Server(f.c, n, { TEXT_READER: 'gemini' }, 1).fetch(ask())
    const again = new Server(f.c, n, { TEXT_READER: 'gemini' }, 1)
    await again.resume()
    await again.fetch(ask())
    expect(f.log).not.toContain('signal')
    f.images.backend = 'image@2'
    await new Server(f.c, n, { TEXT_READER: 'gemini' }, 1).fetch(ask())
    expect(f.log.slice(-3)).toEqual(['signal', 'start image@2', 'timeout 300000'])
  })

  it('gives the backend its settings and nothing else, and keeps no key in storage', async () => {
    const env = { GEMINI_API_KEY: 'g-key', SUPABASE_SECRET_KEY: 'never', LEGACY_FILES: 'true', BOOKS: {}, METRICS_TOKEN: '' }
    expect(settingsFor(env)).toEqual({ PORT: '8080', GEMINI_API_KEY: 'g-key' })
    const n = notes()
    await new Server(fakeContainer().c, n, env, 1).fetch(ask())
    expect([...n.m.values()].join()).not.toContain('g-key')
  })

  it('passes on the reader’s address, not one the browser claims', async () => {
    const f = fakeContainer()
    await new Server(f.c, notes(), {}, 1).fetch(ask({ 'CF-Connecting-IP': '203.0.113.7', 'X-Forwarded-For': '1.1.1.1' }))
    expect(f.seen[0].headers.get('X-Forwarded-For')).toBe('203.0.113.7')
  })

  it('answers 503 when it cannot start, and tries again on the next request', async () => {
    const f = fakeContainer({ dies: true, healthyAfter: 1 })
    const s = new Server(f.c, notes(), {}, 1)
    expect((await s.fetch(ask())).status).toBe(503)
    expect((await s.fetch(ask())).status).toBe(503)
    expect(f.log.filter((l) => l.startsWith('start'))).toHaveLength(2)
  })
})

describe('the Worker', () => {
  const env = envWith(fakeR2().bucket, { CORS_ORIGIN_REGEX: 'https://[a-z0-9-]+-playchessbooks\\.me\\.workers\\.dev' })
  const stub = (awake: boolean) => {
    const got: string[] = []
    const b: BackendStub = {
      awake: async () => awake,
      fetch: async (r) => {
        got.push(new URL(r.url).pathname)
        return new Response('from the backend', { status: 503 })
      },
    }
    return { b, got }
  }
  const send = (path: string, b: BackendStub, method = 'GET', origin = SITE) =>
    handle(new Request(`https://api.test${path}`, { method, headers: { Origin: origin } }), env, b)

  it('answers a health check and a preflight without waking the container', async () => {
    const { b, got } = stub(false)
    expect(await (await send('/api/v1/health', b)).json()).toEqual({ status: 'ok', asleep: true })
    const pre = await send('/api/v1/extract', b, 'OPTIONS')
    expect(pre.status).toBe(204)
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe(SITE)
    expect(got).toEqual([])
    const on = stub(true)
    await send('/api/v1/health', on.b)
    expect(on.got).toEqual(['/api/v1/health'])
  })

  it('lets the site and its previews read answers, and no other site', async () => {
    const { b } = stub(true)
    const allowed = async (o: string) => (await send('/api/v1/styles', b, 'GET', o)).headers.get('Access-Control-Allow-Origin')
    expect(await allowed(SITE)).toBe(SITE)
    expect(await allowed('https://pr1-playchessbooks.me.workers.dev')).toBe('https://pr1-playchessbooks.me.workers.dev')
    expect(await allowed('https://evil.example')).toBeNull()
    expect(await allowed('https://pr1-playchessbooks.me.workers.dev.evil.example')).toBeNull()
    expect((await send('/files/v1/books', b, 'OPTIONS', 'https://evil.example')).status).toBe(403)
  })

  it('runs the backend without a bucket, and says that files are not kept yet', async () => {
    const { b, got } = stub(true)
    const without = envWith(undefined as unknown as R2Bucket, { SUPABASE_SECRET_KEY: 'sb_secret_test' })
    const send = (path: string) => handle(new Request(`https://api.test${path}`, { headers: { Origin: SITE } }), without, b)
    await send('/api/v1/styles')
    expect(got).toEqual(['/api/v1/styles'])
    const files = await send('/files/v1/books')
    expect(files.status).toBe(503)
    expect(files.headers.get('Access-Control-Allow-Origin')).toBe(SITE)
    expect(await copyOldFiles(without)).toBeNull()
  })

  it('sends nothing else to the container', async () => {
    const { b, got } = stub(true)
    for (const p of ['/', '/docs', '/openapi.json', '/api/v1']) expect((await send(p, b)).status).toBe(404)
    expect(got).toEqual([])
  })
})
