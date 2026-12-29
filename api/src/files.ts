// SPDX-License-Identifier: GPL-3.0-or-later
// Readers' book files, in the private R2 bucket at <user id>/<book id>.pdf:
//   GET    /files/v1/books        the reader's files: [{ id, uploadedAt, size }]
//   GET    /files/v1/books/{id}   one PDF
//   PUT    /files/v1/books/{id}   saves one
//   DELETE /files/v1/books/{id}   deletes one
// The folder always comes from the checked token, never from the request, so a reader reaches only
// their own files. The limits are the ones Supabase Storage had: PDF, 50 MB, 10 per account.
//
// While LEGACY_FILES is "true", a file that isn't in R2 yet is read from Supabase Storage with the
// reader's own token, and deleting a book's file deletes it in both.
import { signedIn, type User } from './auth'
import { problem, type Env } from './env'
import { LegacyFiles } from './legacy'

export const MAX_BYTES = 50 * 1024 * 1024
export const MAX_FILES = 10
const BASE = '/files/v1/books'
const BOOK_ID = /^[A-Za-z0-9_-]{1,100}$/

export interface BookFile {
  id: string
  uploadedAt: string
  size: number
}

export const legacyOn = (env: Pick<Env, 'LEGACY_FILES'>) => env.LEGACY_FILES === 'true'
const idOf = (name: string) => name.replace(/^.*\//, '').replace(/\.pdf$/, '')

/** The reader's files, each once: R2's copy wins over an old one in Supabase. */
async function list(env: Env, user: User): Promise<BookFile[]> {
  const files = new Map<string, BookFile>()
  if (legacyOn(env)) {
    for (const f of await new LegacyFiles(env, user.token).list(user.id)) {
      if (!f.id || !f.name.endsWith('.pdf')) continue
      const id = idOf(f.name)
      files.set(id, { id, uploadedAt: f.updated_at ?? f.created_at ?? '', size: f.metadata?.size ?? 0 })
    }
  }
  let cursor: string | undefined
  do {
    const page = await env.BOOKS.list({ prefix: `${user.id}/`, cursor, include: ['customMetadata'] })
    for (const o of page.objects) {
      const id = idOf(o.key)
      files.set(id, { id, uploadedAt: o.customMetadata?.uploadedAt ?? o.uploaded.toISOString(), size: o.size })
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return [...files.values()]
}

function pdf(body: ReadableStream | null, size: string | null): Response {
  // no-store: the address has no user id in it, and two accounts can share a browser.
  const headers: Record<string, string> = { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' }
  if (size) headers['Content-Length'] = size
  return new Response(body, { headers })
}

async function read(env: Env, user: User, key: string): Promise<Response> {
  const kept = await env.BOOKS.get(key)
  if (kept) return pdf(kept.body, String(kept.size))
  const old = legacyOn(env) ? await new LegacyFiles(env, user.token).get(key) : null
  if (old) return pdf(old.body, old.headers.get('Content-Length'))
  return problem(404, 'NOT_FOUND', 'This PDF is not kept in the account.')
}

async function save(req: Request, env: Env, user: User, id: string, key: string): Promise<Response> {
  if (req.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/pdf')
    return problem(415, 'NOT_A_PDF', 'Only PDF files can be kept.')
  const size = Number(req.headers.get('Content-Length') ?? NaN)
  if (!Number.isInteger(size) || size <= 0 || !req.body) return problem(411, 'BAD_REQUEST', 'The file is empty.')
  if (size > MAX_BYTES) return problem(413, 'FILE_TOO_LARGE', 'This PDF is larger than 50 MB.')
  // The app deletes the oldest file first (makeRoomFor); this only stops one that doesn't.
  const others = (await list(env, user)).filter((f) => f.id !== id).length
  if (others >= MAX_FILES) return problem(403, 'TOO_MANY_FILES', `At most ${MAX_FILES} PDFs can be kept.`)
  await env.BOOKS.put(key, req.body, {
    httpMetadata: { contentType: 'application/pdf' },
    customMetadata: { uploadedAt: new Date().toISOString() },
  })
  return new Response(null, { status: 204 })
}

export async function books(req: Request, env: Env): Promise<Response> {
  const user = await signedIn(req, env)
  if (!user) return problem(401, 'AUTH_REQUIRED', 'Please sign in again.')
  const { pathname } = new URL(req.url)
  if (pathname === BASE)
    return req.method === 'GET'
      ? Response.json(await list(env, user), { headers: { 'Cache-Control': 'private, no-store' } })
      : problem(405, 'BAD_REQUEST', 'Not allowed.')
  const id = pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length + 1) : ''
  if (!BOOK_ID.test(id)) return problem(404, 'NOT_FOUND', 'Not found.')
  const key = `${user.id}/${id}.pdf`
  switch (req.method) {
    case 'GET':
      return read(env, user, key)
    case 'PUT':
      return save(req, env, user, id, key)
    case 'DELETE':
      // The old copy first: if that fails, the app hears of it and nothing looks deleted that isn't.
      if (legacyOn(env)) await new LegacyFiles(env, user.token).remove(key)
      await env.BOOKS.delete(key)
      return new Response(null, { status: 204 })
    default:
      return problem(405, 'BAD_REQUEST', 'Not allowed.')
  }
}
