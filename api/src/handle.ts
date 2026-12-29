// SPDX-License-Identifier: GPL-3.0-or-later
import { allowedOrigin, preflight, withCors } from './cors'
import { hasBooks, problem, type Env } from './env'
import { books } from './files'

export interface BackendStub {
  fetch(req: Request): Promise<Response>
  awake(): Promise<boolean>
}

export async function handle(req: Request, env: Env, backend: BackendStub): Promise<Response> {
  const { pathname } = new URL(req.url)
  const origin = allowedOrigin(req, env)
  if (req.method === 'OPTIONS') return preflight(origin)

  if (pathname.startsWith('/api/v1/')) {
    // A health check must not start a sleeping container: that would be billed. Asleep is healthy.
    if (pathname === '/api/v1/health' && req.method === 'GET' && !(await backend.awake()))
      return withCors(Response.json({ status: 'ok', asleep: true }, { headers: { 'Cache-Control': 'no-store' } }), origin)
    const res = await backend.fetch(req)
    // The backend sets its own CORS headers; an answer it never saw (503) needs one.
    return res.headers.has('Access-Control-Allow-Origin') ? res : withCors(res, origin)
  }

  if (pathname.startsWith('/files/v1/')) {
    if (!hasBooks(env)) return withCors(problem(503, 'UNAVAILABLE', 'Book files are not kept here yet.'), origin)
    try {
      return withCors(await books(req, env), origin)
    } catch (e) {
      console.error(`FILES_FAILED ${req.method}: ${String(e)}`)
      return withCors(problem(502, 'UNAVAILABLE', 'The book files are not available right now. Please try again.'), origin)
    }
  }
  return problem(404, 'NOT_FOUND', 'Not found.')
}
