// SPDX-License-Identifier: GPL-3.0-or-later
// Where the PDFs that readers keep are stored. With VITE_BOOK_FILES_URL set, the Worker in api/
// (Cloudflare R2, which also reads the old files still in Supabase). Without it, the book-files
// bucket in Supabase Storage. Both keep a reader to their own files.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Progress } from './repo'
import { canTrack, downloadWithProgress, transfer, uploadWithProgress } from './storageTransfer'

export const BOOK_BUCKET = 'book-files'
const PAGE = 1000

export interface KeptFile {
  bookId: string
  /** ISO time: the oldest makes room for a new one. */
  uploadedAt: string
}

export interface BookFiles {
  list(): Promise<KeptFile[]>
  /** The PDF, or undefined when it can't be downloaded. */
  get(bookId: string, onProgress?: Progress): Promise<Blob | undefined>
  put(bookId: string, pdf: Blob, onProgress?: Progress): Promise<void>
  /** Files that aren't there are fine. */
  remove(bookIds: string[]): Promise<void>
}

/** The account already has as many PDFs as it may keep. */
export class TooManyFiles extends Error {}

const URL_ = (import.meta.env.VITE_BOOK_FILES_URL as string | undefined)?.replace(/\/+$/, '')

export function bookFiles(sb: SupabaseClient, userId: string, base = URL_): BookFiles {
  return base ? workerFiles(sb, base) : supabaseFiles(sb, userId)
}

function supabaseFiles(sb: SupabaseClient, userId: string): BookFiles {
  const bucket = () => sb.storage.from(BOOK_BUCKET)
  const path = (bookId: string) => `${userId}/${encodeURIComponent(bookId)}.pdf`
  return {
    async list() {
      const { data, error } = await bucket().list(userId, { limit: PAGE })
      if (error) throw new Error(error.message)
      return (data ?? [])
        .filter((f) => f.name.endsWith('.pdf'))
        .map((f) => ({
          bookId: decodeURIComponent(f.name.slice(0, -'.pdf'.length)),
          uploadedAt: f.updated_at ?? f.created_at ?? '',
        }))
    },
    async get(bookId, onProgress) {
      if (onProgress && canTrack())
        return downloadWithProgress(sb, BOOK_BUCKET, path(bookId), onProgress)
      const { data, error } = await bucket().download(path(bookId))
      return error ? undefined : data
    },
    async put(bookId, pdf, onProgress) {
      let message: string | undefined
      if (onProgress && canTrack())
        await uploadWithProgress(sb, BOOK_BUCKET, path(bookId), pdf, onProgress).catch(
          (e: Error) => (message = e.message),
        )
      else {
        const options = { upsert: true, contentType: 'application/pdf' }
        message = (await bucket().upload(path(bookId), pdf, options)).error?.message
      }
      // The bucket's policy counts the account's PDFs too (private.limits).
      if (message && /row-level security|unauthorized/i.test(message)) throw new TooManyFiles()
      if (message) throw new Error(message)
    },
    async remove(bookIds) {
      if (!bookIds.length) return
      const { error } = await bucket().remove(bookIds.map(path))
      if (error) throw new Error(error.message)
    },
  }
}

function workerFiles(sb: SupabaseClient, base: string): BookFiles {
  const url = (bookId?: string) =>
    `${base}/files/v1/books${bookId === undefined ? '' : `/${encodeURIComponent(bookId)}`}`
  async function auth(): Promise<Record<string, string>> {
    const { data } = await sb.auth.getSession()
    return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}
  }
  /** The Worker's errors look like the API's: { error: { code, message } }. */
  async function refuse(status: number, body: string): Promise<never> {
    let error: { code?: string; message?: string } | undefined
    try {
      error = (JSON.parse(body) as { error?: typeof error }).error
    } catch {
      // Not JSON: say the status.
    }
    if (error?.code === 'TOO_MANY_FILES') throw new TooManyFiles()
    throw new Error(error?.message ?? `The book files answered ${status}.`)
  }
  return {
    async list() {
      const r = await fetch(url(), { headers: await auth() })
      if (!r.ok) return refuse(r.status, await r.text())
      const files = (await r.json()) as { id: string; uploadedAt: string }[]
      return files.map((f) => ({ bookId: f.id, uploadedAt: f.uploadedAt }))
    },
    async get(bookId, onProgress) {
      const res = await transfer('GET', url(bookId), await auth(), { onProgress }).catch(() => null)
      return res && res.status === 200 ? res.blob : undefined
    },
    async put(bookId, pdf, onProgress) {
      const headers = { ...(await auth()), 'Content-Type': 'application/pdf' }
      const res = await transfer('PUT', url(bookId), headers, { body: pdf, onProgress })
      if (res.status >= 300) await refuse(res.status, await res.blob.text())
    },
    async remove(bookIds) {
      for (const id of bookIds) {
        const r = await fetch(url(id), { method: 'DELETE', headers: await auth() })
        if (!r.ok) await refuse(r.status, await r.text())
      }
    },
  }
}
