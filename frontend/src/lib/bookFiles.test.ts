// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { bookFiles, TooManyFiles } from './bookFiles'

const API = 'https://api.test'
const sb = {
  auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) },
} as unknown as SupabaseClient

/** Answers fetch and XMLHttpRequest alike, and keeps what was asked. */
function server(answer: (method: string, url: string) => { status: number; body?: string }) {
  const asked: { method: string; url: string; auth?: string; type?: string }[] = []
  const reply = (method: string, url: string, h: Record<string, string>) => {
    asked.push({ method, url, auth: h.Authorization, type: h['Content-Type'] })
    return answer(method, url)
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const r = reply(init.method ?? 'GET', url, (init.headers ?? {}) as Record<string, string>)
    return new Response(r.body ?? null, { status: r.status })
  })
  class Xhr {
    status = 0
    response: Blob | null = null
    responseType = ''
    upload: { onprogress?: (e: object) => void } = {}
    onprogress?: (e: object) => void
    onload?: () => void
    onerror?: () => void
    private to: [string, string] = ['', '']
    private headers: Record<string, string> = {}
    open(method: string, url: string) {
      this.to = [method, url]
    }
    setRequestHeader(k: string, v: string) {
      this.headers[k] = v
    }
    send(body?: Blob) {
      const r = reply(...this.to, this.headers)
      if (r.status === 0) return this.onerror?.()
      const half = { lengthComputable: true, loaded: 1, total: 2 }
      if (body) this.upload.onprogress?.(half)
      else this.onprogress?.(half)
      this.status = r.status
      this.response = new Blob([r.body ?? ''])
      this.onload?.()
    }
  }
  vi.stubGlobal('XMLHttpRequest', Xhr)
  return asked
}

afterEach(() => vi.unstubAllGlobals())

describe('book files in R2', () => {
  const files = bookFiles(sb, 'user-1', API)
  const pdf = new Blob(['%PDF'], { type: 'application/pdf' })

  it('sends the token with every request, and the reader’s id with none', async () => {
    const asked = server((m, u) =>
      m === 'GET' && u.endsWith('/books')
        ? { status: 200, body: '[{"id":"b1","uploadedAt":"2026-12-20T00:00:00Z","size":4}]' }
        : { status: m === 'GET' ? 200 : 204, body: m === 'GET' ? '%PDF' : undefined },
    )
    const progress: number[] = []
    expect(await files.list()).toEqual([{ bookId: 'b1', uploadedAt: '2026-12-20T00:00:00Z' }])
    await files.put('b1', pdf, (p) => progress.push(p))
    expect((await files.get('b1', (p) => progress.push(p)))?.size).toBe(4)
    await files.remove(['b1', 'b2'])
    expect(progress).toEqual([0.5, 1, 0.5, 1])
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      'GET https://api.test/files/v1/books',
      'PUT https://api.test/files/v1/books/b1',
      'GET https://api.test/files/v1/books/b1',
      'DELETE https://api.test/files/v1/books/b1',
      'DELETE https://api.test/files/v1/books/b2',
    ])
    expect(asked.every((a) => a.auth === 'Bearer jwt' && !a.url.includes('user-1'))).toBe(true)
    expect(asked[1].type).toBe('application/pdf')
  })

  it('says why a PDF was not saved', async () => {
    server(() => ({
      status: 403,
      body: '{"error":{"code":"TOO_MANY_FILES","message":"At most 10"}}',
    }))
    await expect(files.put('b', pdf)).rejects.toBeInstanceOf(TooManyFiles)
    server(() => ({ status: 413, body: '{"error":{"message":"This PDF is larger than 50 MB."}}' }))
    await expect(files.put('b', pdf)).rejects.toThrow('larger than 50 MB')
    server(() => ({ status: 0 }))
    await expect(files.put('b', pdf)).rejects.toThrow('connection')
  })

  it('has no PDF when it is missing or can’t be reached, as before', async () => {
    server(() => ({ status: 404, body: '{}' }))
    expect(await files.get('b')).toBeUndefined()
    server(() => ({ status: 0 }))
    expect(await files.get('b')).toBeUndefined()
  })

  it('does not say that a file is deleted when it isn’t', async () => {
    server(() => ({ status: 502, body: 'Bad gateway' }))
    await expect(files.remove(['b'])).rejects.toThrow('502')
    await expect(files.list()).rejects.toThrow('502')
  })
})
