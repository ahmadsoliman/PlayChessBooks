// SPDX-License-Identifier: GPL-3.0-or-later
// Supabase Storage uploads and downloads that say how far they got. supabase-js uses fetch,
// which can't report upload progress, so these use XMLHttpRequest against the same Storage
// API (POST /object/{bucket}/{path}, GET /object/authenticated/{bucket}/{path}). `transfer` does
// the same for any address (bookFiles.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Progress } from './repo'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** Progress can be reported here: a browser with XMLHttpRequest and a configured Supabase. */
export const canTrack = () => typeof XMLHttpRequest !== 'undefined' && Boolean(URL_ && KEY)

export class StorageError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function objectUrl(bucket: string, path: string, authenticated: boolean) {
  const base = URL_!.replace(/\/+$/, '')
  return `${base}/storage/v1/object/${authenticated ? 'authenticated/' : ''}${bucket}/${path}`
}

async function headers(sb: SupabaseClient): Promise<Record<string, string>> {
  const { data } = await sb.auth.getSession()
  return {
    apikey: KEY!,
    authorization: `Bearer ${data.session?.access_token ?? KEY}`,
  }
}

function errorOf(xhr: XMLHttpRequest): StorageError {
  let message = xhr.statusText || 'The file could not be sent.'
  try {
    const body = JSON.parse(
      typeof xhr.response === 'string' ? xhr.response : (xhr.responseText ?? ''),
    ) as {
      message?: string
      error?: string
    }
    message = body.message || body.error || message
  } catch {
    // Not JSON: keep the status text.
  }
  return new StorageError(message, xhr.status)
}

export async function uploadWithProgress(
  sb: SupabaseClient,
  bucket: string,
  path: string,
  file: Blob,
  onProgress: Progress,
): Promise<void> {
  const head = await headers(sb)
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', objectUrl(bucket, path, false))
    for (const [k, v] of Object.entries(head)) xhr.setRequestHeader(k, v)
    xhr.setRequestHeader('x-upsert', 'true')
    xhr.setRequestHeader('content-type', 'application/pdf')
    xhr.setRequestHeader('cache-control', 'max-age=3600')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve()
      } else reject(errorOf(xhr))
    }
    xhr.onerror = () => reject(new StorageError('The connection was lost while sending.', 0))
    xhr.send(file)
  })
}

/** The file, or undefined when it can't be downloaded (as supabase-js answers with an error). */
export async function downloadWithProgress(
  sb: SupabaseClient,
  bucket: string,
  path: string,
  onProgress: Progress,
): Promise<Blob | undefined> {
  const head = await headers(sb)
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', objectUrl(bucket, path, true))
    xhr.responseType = 'blob'
    for (const [k, v] of Object.entries(head)) xhr.setRequestHeader(k, v)
    xhr.onprogress = (e) => {
      if (e.lengthComputable && e.total) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1)
        resolve(xhr.response as Blob)
      } else resolve(undefined)
    }
    xhr.onerror = () => resolve(undefined)
    xhr.send()
  })
}

/** One request with its progress, as a whole answer. Rejects when the connection is lost. */
export function transfer(
  method: 'GET' | 'PUT',
  url: string,
  headers: Record<string, string>,
  { body, onProgress }: { body?: Blob; onProgress?: Progress } = {},
): Promise<{ status: number; blob: Blob }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, url)
    xhr.responseType = 'blob'
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    const report = (e: ProgressEvent) => {
      if (e.lengthComputable && e.total) onProgress?.(e.loaded / e.total)
    }
    if (body) xhr.upload.onprogress = report
    else xhr.onprogress = report
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) onProgress?.(1)
      resolve({ status: xhr.status, blob: (xhr.response as Blob | null) ?? new Blob() })
    }
    xhr.onerror = () => reject(new StorageError('The connection was lost.', 0))
    xhr.send(body)
  })
}
