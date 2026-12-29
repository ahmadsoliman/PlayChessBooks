// SPDX-License-Identifier: GPL-3.0-or-later
// api.playchessbooks.site (README.md): /api/v1/* goes to the Python backend in its container,
// /files/v1/* are readers' book files in R2 and the site's own free books.
import { DurableObject } from 'cloudflare:workers'
import { copyOldFiles } from './copy'
import type { Env } from './env'
import { handle } from './handle'
import { keepScans } from './library'
import { Server, type Container, type Line, type Notes } from './server'

export class Backend extends DurableObject<Env> {
  private server: Server

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.server = new Server(
      ctx.container as unknown as Container,
      ctx.storage as unknown as Notes,
      env as unknown as Record<string, unknown>,
    )
    void ctx.blockConcurrencyWhile(() => this.server.resume())
  }

  awake(): boolean {
    return this.server.running
  }

  wake(): Promise<void> {
    return this.server.wake()
  }

  logs(): Promise<Line[]> {
    return this.server.logs()
  }

  override fetch(req: Request): Promise<Response> {
    return this.server.fetch(req)
  }
}

/** The one backend. A name, not a random id: every request reaches the same container. In the EU,
 * as the privacy policy says, and near Supabase (Ireland). */
const backend = (env: Env) =>
  env.BACKEND.jurisdiction('eu').getByName('backend') as unknown as {
    fetch(req: Request): Promise<Response>
    awake(): Promise<boolean>
    wake(): Promise<void>
    logs(): Promise<Line[]>
  }

export default {
  fetch: (req, env, ctx) => handle(req, env, backend(env), (work) => ctx.waitUntil(work)),
  async scheduled(_event, env) {
    await keepScans(env)
    const report = await copyOldFiles(env)
    if (report) console.log(`BOOK_COPY ${JSON.stringify(report)}`)
  },
} satisfies ExportedHandler<Env>
