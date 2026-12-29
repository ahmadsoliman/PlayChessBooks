// SPDX-License-Identifier: GPL-3.0-or-later
// Copies the old book files from Supabase Storage to R2, a few every 5 minutes, while the secret
// SUPABASE_SECRET_KEY is set. It never deletes or changes anything in Supabase, and never replaces
// a file that is already in R2.
//
// Each copy is checked: the MD5 of the bytes that came from Supabase must be the MD5 that R2 worked
// out for what it stored, and the size must be the one Supabase lists. A copy that fails is
// deleted and tried again on the next run. The log line BOOK_COPY says how many files there are and
// how many are left. `goneFromSupabase` are copies whose original was deleted since, by an app from
// before the switch: they are only named, for a person to look at, never deleted from here.
import { hasBooks, type Env } from './env'
import { LegacyFiles, type Listed } from './legacy'

const FILES_PER_RUN = 4

export interface CopyReport {
  total: number
  inR2: number
  copied: number
  failed: string[]
  left: number
  goneFromSupabase: string[]
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

async function copyOne(env: Env, from: LegacyFiles, key: string, file: Listed): Promise<string | null> {
  const res = await from.get(key)
  if (!res?.body) return 'not in Supabase any more'
  const size = Number(res.headers.get('Content-Length') ?? file.metadata?.size)
  if (file.metadata?.size !== undefined && file.metadata.size !== size) {
    await res.body.cancel()
    return 'the size differs from the list'
  }
  const [store, check] = res.body.tee()
  const digest = new crypto.DigestStream('MD5')
  const sized = new FixedLengthStream(size)
  const [kept] = await Promise.all([
    env.BOOKS.put(key, sized.readable, {
      httpMetadata: { contentType: 'application/pdf' },
      customMetadata: { uploadedAt: file.updated_at ?? file.created_at ?? '', copiedFrom: 'supabase' },
    }),
    store.pipeTo(sized.writable),
    check.pipeTo(digest),
  ])
  const md5 = hex(await digest.digest)
  if (!kept?.checksums.md5 || hex(kept.checksums.md5) !== md5 || kept.size !== size) {
    await env.BOOKS.delete(key)
    return 'the copy is not the same'
  }
  // Deleted by its reader while it was being copied: don't bring it back.
  const [folder, name] = key.split('/')
  if (!(await from.list(folder)).some((f) => f.name === name)) {
    await env.BOOKS.delete(key)
    return 'deleted meanwhile'
  }
  return null
}

export async function copyOldFiles(env: Env, perRun = FILES_PER_RUN): Promise<CopyReport | null> {
  if (!env.SUPABASE_SECRET_KEY || !hasBooks(env)) return null
  const from = new LegacyFiles(env, env.SUPABASE_SECRET_KEY, true)
  const report: CopyReport = { total: 0, inR2: 0, copied: 0, failed: [], left: 0, goneFromSupabase: [] }
  const originals = new Set<string>()
  for (const folder of (await from.list('')).filter((f) => !f.id)) {
    for (const file of (await from.list(folder.name)).filter((f) => f.id)) {
      const key = `${folder.name}/${file.name}`
      originals.add(key)
      report.total++
      if (await env.BOOKS.head(key)) report.inR2++
      else if (report.copied + report.failed.length >= perRun) report.left++
      else {
        const why = await copyOne(env, from, key, file).catch((e: unknown) => String(e))
        if (why) {
          report.failed.push(why)
          report.left++
        } else {
          report.copied++
          report.inR2++
        }
      }
    }
  }
  let cursor: string | undefined
  do {
    const page = await env.BOOKS.list({ cursor, include: ['customMetadata'] })
    for (const o of page.objects)
      if (o.customMetadata?.copiedFrom === 'supabase' && !originals.has(o.key)) report.goneFromSupabase.push(o.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return report
}
