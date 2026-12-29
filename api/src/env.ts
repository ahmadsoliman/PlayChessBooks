// SPDX-License-Identifier: GPL-3.0-or-later
export interface Env {
  BACKEND: DurableObjectNamespace
  BOOKS: R2Bucket
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  /** Only while old files are being copied (copy.ts); remove it afterwards. */
  SUPABASE_SECRET_KEY?: string
  LEGACY_FILES?: string
  CORS_ORIGINS: string
  CORS_ORIGIN_REGEX?: string
}

/** False until the R2 bucket is made and bound in wrangler.jsonc (README.md, step 2). */
export const hasBooks = (env: Env) => Boolean((env as Partial<Env>).BOOKS)

/** An answer in the shape of the backend's errors, which the app already understands. */
export function problem(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message, detail: {} } }, { status, headers: { 'Cache-Control': 'no-store' } })
}
