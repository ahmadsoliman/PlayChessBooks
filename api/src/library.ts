// SPDX-License-Identifier: GPL-3.0-or-later
// The site's own free books (backend/books/README.md), for signed-in readers only:
//   GET /files/v1/library/{book}                    its contents with all the text, and its borders
//   GET /files/v1/library/{book}/lessons/{lesson}   one lesson
//   GET /files/v1/library/{book}/pdf                the scan
// Nothing here is answered without a good token. The first lessons, which are open to everyone, are
// files of the website instead.
//
// The scans are in the private bucket at library/{book}-{start of its SHA-256}.pdf, a folder no
// reader's file can be in. keepScans() fetches one that is missing from its source, and R2 refuses it
// unless it is, byte for byte, the file that the borders were measured on.
import chessFundamentals from '../library/chess-fundamentals.json'
import { signedIn } from './auth'
import { hasBooks, problem, type Env } from './env'

export interface LibraryBook {
  pdf: { url: string; sha256: string; bytes: number; pages: number }
  book: { slug: string } & Record<string, unknown>
  /** Each lesson's JSON, as text. */
  lessons: Record<string, string>
}

export const BASE = '/files/v1/library/'
const LIBRARY = new Map(([chessFundamentals] as LibraryBook[]).map((b) => [b.book.slug, b]))

export const scanKey = ({ book, pdf }: LibraryBook) => `library/${book.slug}-${pdf.sha256.slice(0, 12)}.pdf`

// no-store: a shared browser must not show it after its reader has signed out.
const PRIVATE = { 'Cache-Control': 'private, no-store' }

export async function library(req: Request, env: Env): Promise<Response> {
  if (!(await signedIn(req, env))) return problem(401, 'AUTH_REQUIRED', 'Please sign in to read this book.')
  if (req.method !== 'GET') return problem(405, 'BAD_REQUEST', 'Not allowed.')
  const [slug, what, lesson, ...rest] = new URL(req.url).pathname.slice(BASE.length).split('/')
  const found = LIBRARY.get(slug)
  if (!found || rest.length) return problem(404, 'NOT_FOUND', 'Not found.')
  if (what === undefined) return Response.json(found.book, { headers: PRIVATE })
  if (what === 'lessons' && lesson && Object.hasOwn(found.lessons, lesson))
    return new Response(found.lessons[lesson], { headers: { ...PRIVATE, 'Content-Type': 'application/json' } })
  if (what === 'pdf' && lesson === undefined) {
    const scan = hasBooks(env) ? await env.BOOKS.get(scanKey(found)) : null
    if (!scan) return problem(503, 'UNAVAILABLE', 'The PDF of this book is not here yet. Please try again in a few minutes.')
    return new Response(scan.body, {
      headers: { ...PRIVATE, 'Content-Type': 'application/pdf', 'Content-Length': String(scan.size) },
    })
  }
  return problem(404, 'NOT_FOUND', 'Not found.')
}

/** Puts the scans that are missing from the bucket there. Runs every few minutes; once they are all
 * there it only looks. */
export async function keepScans(env: Env, books: Iterable<LibraryBook> = LIBRARY.values()): Promise<void> {
  if (!hasBooks(env)) return
  for (const one of books) {
    const key = scanKey(one)
    if (await env.BOOKS.head(key)) continue
    try {
      const res = await fetch(one.pdf.url)
      if (!res.ok || !res.body) throw new Error(`its source answered ${res.status}`)
      const sized = new FixedLengthStream(one.pdf.bytes)
      await Promise.all([
        env.BOOKS.put(key, sized.readable, { httpMetadata: { contentType: 'application/pdf' }, sha256: one.pdf.sha256 }),
        res.body.pipeTo(sized.writable),
      ])
      console.log(`LIBRARY_SCAN ${key} is kept`)
    } catch (e) {
      console.error(`LIBRARY_SCAN ${key} could not be kept: ${String(e)}`)
    }
  }
}
