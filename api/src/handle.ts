// SPDX-License-Identifier: GPL-3.0-or-later
import { allowedOrigin, preflight, withCors } from './cors'
import { hasBooks, problem, type Env } from './env'
import { books } from './files'
import { BASE as LIBRARY, library } from './library'
import type { Line } from './server'

export interface BackendStub {
  fetch(req: Request): Promise<Response>
  awake(): Promise<boolean>
  wake(): Promise<void>
  logs(): Promise<Line[]>
}

/** Logs what the backend logged since the last request. A container's own output doesn't reach
 * Workers Logs (none of it did on Dec 29, 2026), so its errors would go unseen. From here they reach
 * Workers Logs, the dashboard and its alert emails (dashboard/src/sources/server.ts). */
export async function passOnLogs(backend: BackendStub): Promise<void> {
  for (const { level, text } of await backend.logs()) {
    if (level === 'ERROR' || level === 'CRITICAL') console.error(text)
    else if (level === 'WARNING') console.warn(text)
    else console.log(text)
  }
}

/** `later` finishes work after the answer has gone out (ctx.waitUntil). */
export async function handle(
  req: Request, env: Env, backend: BackendStub, later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url)
  const origin = allowedOrigin(req, env)
  if (req.method === 'OPTIONS') return preflight(origin)

  if (pathname.startsWith('/api/v1/')) {
    // A health check must not start a sleeping container: that would be billed. Asleep is healthy.
    // The app asks with ?wake=1 when its reader is about to need the server (frontend/src/lib/wake.ts):
    // a start takes 10 to 20 seconds, and this one is answered at once.
    if (pathname === '/api/v1/health' && req.method === 'GET' && !(await backend.awake())) {
      if (searchParams.get('wake') === '1') later(backend.wake())
      return withCors(Response.json({ status: 'ok', asleep: true }, { headers: { 'Cache-Control': 'no-store' } }), origin)
    }
    const res = await backend.fetch(req)
    later(passOnLogs(backend))
    // The backend sets its own CORS headers; an answer it never saw (503) needs one.
    return res.headers.has('Access-Control-Allow-Origin') ? res : withCors(res, origin)
  }

  if (pathname.startsWith('/files/v1/')) {
    const inLibrary = pathname.startsWith(LIBRARY)
    if (!inLibrary && !hasBooks(env)) return withCors(problem(503, 'UNAVAILABLE', 'Book files are not kept here yet.'), origin)
    try {
      return withCors(await (inLibrary ? library : books)(req, env), origin)
    } catch (e) {
      console.error(`FILES_FAILED ${req.method}: ${String(e)}`)
      return withCors(problem(502, 'UNAVAILABLE', 'The book files are not available right now. Please try again.'), origin)
    }
  }
  return problem(404, 'NOT_FOUND', 'Not found.')
}
