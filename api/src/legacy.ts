// SPDX-License-Identifier: GPL-3.0-or-later
// The book files still in Supabase Storage (bucket book-files). With a reader's own token its
// row-level rules still decide what the reader may see. With the secret key (copy.ts) all of it.
import type { Env } from './env'

export type Source = Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>
export interface Listed {
  /** null for a folder. */
  id: string | null
  name: string
  created_at: string | null
  updated_at: string | null
  metadata: { size?: number } | null
}

const PAGE = 1000

export class LegacyFiles {
  constructor(
    private env: Source,
    /** A reader's access token, or the project's secret key. */
    private key: string,
    private secret = false,
  ) {}

  private send(path: string, init: { method?: string; body?: string } = {}): Promise<Response> {
    const headers: Record<string, string> = { apikey: this.secret ? this.key : this.env.SUPABASE_PUBLISHABLE_KEY }
    // A new sb_secret_ key is not a token: it goes in apikey alone.
    if (!this.secret || this.key.startsWith('eyJ')) headers.Authorization = `Bearer ${this.key}`
    if (init.body) headers['Content-Type'] = 'application/json'
    return fetch(`${this.env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/${path}`, { ...init, headers })
  }

  async list(folder: string): Promise<Listed[]> {
    const out: Listed[] = []
    for (;;) {
      const r = await this.send('list/book-files', {
        method: 'POST',
        body: JSON.stringify({ prefix: folder, limit: PAGE, offset: out.length, sortBy: { column: 'name', order: 'asc' } }),
      })
      if (!r.ok) throw new Error(`Supabase Storage list answered ${r.status}`)
      const page = (await r.json()) as Listed[]
      out.push(...page)
      if (page.length < PAGE) return out
    }
  }

  /** The file, or null when it isn't there. */
  async get(key: string): Promise<Response | null> {
    const r = await this.send(`authenticated/book-files/${key}`)
    if (r.ok) return r
    await r.body?.cancel()
    // Storage says 400 for a missing file.
    if (r.status === 404 || r.status === 400) return null
    throw new Error(`Supabase Storage answered ${r.status}`)
  }

  /** Deletes the file. One that isn't there is fine. */
  async remove(key: string): Promise<void> {
    const r = await this.send('book-files', { method: 'DELETE', body: JSON.stringify({ prefixes: [key] }) })
    await r.body?.cancel()
    if (!r.ok) throw new Error(`Supabase Storage delete answered ${r.status}`)
  }
}
