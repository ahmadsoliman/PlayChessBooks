// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetKeys } from '../src/auth'
import { copyOldFiles } from '../src/copy'
import { handle, type BackendStub } from '../src/handle'
import { ANA, BOB, SECRET, SITE, envWith, fakeR2, fakeSupabase, pdf, token, workersStreams } from './fakes'

const noBackend: BackendStub = {
  fetch: () => Promise.reject(new Error('not used')), awake: async () => false,
  wake: async () => {}, logs: async () => [],
}
let r2: ReturnType<typeof fakeR2>
let old: ReturnType<typeof fakeSupabase>

beforeEach(() => {
  resetKeys()
  r2 = fakeR2()
  old = fakeSupabase()
})
afterEach(() => vi.unstubAllGlobals())

async function call(method: string, path: string, who: string | null, body?: Uint8Array<ArrayBuffer>, extra: Record<string, string> = {}, env = envWith(r2.bucket)) {
  const headers: Record<string, string> = { Origin: SITE, ...extra }
  if (who) headers.Authorization = `Bearer ${who}`
  if (body) Object.assign(headers, { 'Content-Type': 'application/pdf', 'Content-Length': String(body.length), ...extra })
  return handle(new Request(`https://api.test${path}`, { method, headers, body }), env, noBackend, () => {})
}

describe('book files', () => {
  it('saves, lists, reads and deletes a PDF of the signed-in reader', async () => {
    const ana = await token(ANA)
    expect((await call('PUT', '/files/v1/books/b1', ana, pdf('one'))).status).toBe(204)
    expect([...r2.files.keys()]).toEqual([`${ANA}/b1.pdf`])
    expect(await (await call('GET', '/files/v1/books', ana)).json()).toMatchObject([{ id: 'b1', size: 8 }])
    const got = await call('GET', '/files/v1/books/b1', ana)
    expect(await got.text()).toBe('%PDF one')
    expect(got.headers.get('Cache-Control')).toContain('no-store')
    expect(got.headers.get('Access-Control-Allow-Origin')).toBe(SITE)
    expect((await call('DELETE', '/files/v1/books/b1', ana)).status).toBe(204)
    expect(r2.files.size).toBe(0)
    expect((await call('GET', '/files/v1/books/b1', ana)).status).toBe(404)
  })

  it('never shows or changes another reader’s files', async () => {
    const [ana, bob] = [await token(ANA), await token(BOB)]
    await call('PUT', '/files/v1/books/b1', ana, pdf('one'))
    old.files.set(`${ANA}/b2.pdf`, pdf('two'))
    expect(await (await call('GET', '/files/v1/books', bob)).json()).toEqual([])
    for (const id of ['b1', 'b2', `..%2F${ANA}%2Fb1`, `${ANA}/b1`, `../${ANA}/b1`]) {
      expect((await call('GET', `/files/v1/books/${id}`, bob)).status).toBe(404)
      await call('DELETE', `/files/v1/books/${id}`, bob)
    }
    expect(r2.files.size + old.files.size).toBe(2)
  })

  it('refuses a request without a good token', async () => {
    const past = Math.floor(Date.now() / 1000) - 60
    const bad = [
      null, 'nonsense', await token(ANA, {}, true), await token(ANA, { exp: past }), await token(ANA, { iss: 'https://evil.example/auth/v1' }),
      await token(ANA, { role: 'anon' }), await token(ANA, { is_anonymous: true }), await token(ANA, { aud: 'other' }), await token('../x'),
      `${Buffer.from('{"alg":"none"}').toString('base64url')}.${(await token(ANA)).split('.')[1]}.x`,
    ]
    for (const t of bad) expect((await call('GET', '/files/v1/books', t)).status).toBe(401)
  })

  it('keeps the limits: PDF, 50 MB, 10 files', async () => {
    const ana = await token(ANA)
    expect((await call('PUT', '/files/v1/books/b', ana, pdf('x'), { 'Content-Type': 'text/html' })).status).toBe(415)
    expect((await call('PUT', '/files/v1/books/b', ana, pdf('x'), { 'Content-Length': String(51 * 1024 * 1024) })).status).toBe(413)
    // Old files in Supabase count too, and a file in both counts once.
    for (let i = 0; i < 5; i++) old.files.set(`${ANA}/b${i}.pdf`, pdf('old'))
    for (let i = 4; i < 10; i++) expect((await call('PUT', `/files/v1/books/b${i}`, ana, pdf('new'))).status).toBe(204)
    expect((await call('PUT', '/files/v1/books/b10', ana, pdf('new'))).status).toBe(403)
    expect((await call('PUT', '/files/v1/books/b2', ana, pdf('again'))).status).toBe(204)
  })

  it('reads an old file from Supabase, and deletes it in both places', async () => {
    const ana = await token(ANA)
    old.files.set(`${ANA}/b1.pdf`, pdf('old'))
    expect(await (await call('GET', '/files/v1/books/b1', ana)).text()).toBe('%PDF old')
    await call('PUT', '/files/v1/books/b1', ana, pdf('new'))
    expect(await (await call('GET', '/files/v1/books/b1', ana)).text()).toBe('%PDF new')
    await call('DELETE', '/files/v1/books/b1', ana)
    expect(r2.files.size + old.files.size).toBe(0)
  })

  it('leaves Supabase alone once everything is copied', async () => {
    old.files.set(`${ANA}/b1.pdf`, pdf('old'))
    const env = envWith(r2.bucket, { LEGACY_FILES: 'false' })
    expect((await call('GET', '/files/v1/books/b1', await token(ANA), undefined, {}, env)).status).toBe(404)
    expect(old.calls.filter((c) => c.includes('/storage/'))).toEqual([])
  })
})

describe('copying the old files', () => {
  const env = () => envWith(r2.bucket, { SUPABASE_SECRET_KEY: SECRET })
  beforeEach(() => {
    workersStreams()
    for (const [u, n] of [[ANA, 3], [BOB, 3]] as const) for (let i = 0; i < n; i++) old.files.set(`${u}/b${i}.pdf`, pdf(`${u} ${i}`))
  })

  it('does nothing without the key', async () => {
    expect(await copyOldFiles(envWith(r2.bucket))).toBeNull()
    expect(old.calls).toEqual([])
  })

  it('copies a few a run until none is left, and changes nothing in Supabase', async () => {
    const before = new Map(old.files)
    expect(await copyOldFiles(env(), 4)).toEqual({ total: 6, inR2: 4, copied: 4, failed: [], left: 2, goneFromSupabase: [] })
    expect(await copyOldFiles(env(), 4)).toEqual({ total: 6, inR2: 6, copied: 2, failed: [], left: 0, goneFromSupabase: [] })
    expect(old.files).toEqual(before)
    for (const [k, data] of old.files) expect(Buffer.from(r2.files.get(k)!.data)).toEqual(Buffer.from(data))
    // The upload time comes along: it decides which file makes room for a new one.
    expect(r2.files.get(`${ANA}/b0.pdf`)!.meta.uploadedAt).toBe('2026-12-20T00:00:00Z')
  })

  it('does not replace a newer file', async () => {
    await r2.bucket.put(`${ANA}/b0.pdf`, pdf('newer').buffer, { customMetadata: {} })
    await copyOldFiles(env(), 10)
    expect(Buffer.from(r2.files.get(`${ANA}/b0.pdf`)!.data).toString()).toBe('%PDF newer')
  })

  it('names a copy whose original was deleted, and keeps it', async () => {
    await copyOldFiles(env(), 10)
    old.files.delete(`${BOB}/b1.pdf`)
    expect((await copyOldFiles(env(), 10))?.goneFromSupabase).toEqual([`${BOB}/b1.pdf`])
    expect(r2.files.has(`${BOB}/b1.pdf`)).toBe(true)
  })

  it('throws away a copy that is not the same, and says so', async () => {
    r2.state.corrupt = true
    const report = await copyOldFiles(env(), 2)
    expect(report).toMatchObject({ copied: 0, left: 6, failed: ['the copy is not the same', 'the copy is not the same'] })
    expect(r2.files.size).toBe(0)
  })
})
