// SPDX-License-Identifier: GPL-3.0-or-later
// Which sites may call this Worker from a browser: the same CORS_ORIGINS and CORS_ORIGIN_REGEX as
// the backend. The Worker answers the browser's preflight requests itself, so they never start
// the container.
import type { Env } from './env'

export function allowedOrigin(req: Request, env: Pick<Env, 'CORS_ORIGINS' | 'CORS_ORIGIN_REGEX'>): string | null {
  const origin = req.headers.get('Origin')
  if (!origin) return null
  if ((JSON.parse(env.CORS_ORIGINS) as string[]).includes(origin)) return origin
  // As in the backend, the whole origin has to match.
  if (env.CORS_ORIGIN_REGEX && new RegExp(`^(?:${env.CORS_ORIGIN_REGEX})$`).test(origin)) return origin
  return null
}

export function preflight(origin: string | null): Response {
  if (!origin) return new Response(null, { status: 403 })
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '7200',
      Vary: 'Origin',
    },
  })
}

/** The answer with the header a browser needs to read it. */
export function withCors(res: Response, origin: string | null): Response {
  const out = new Response(res.body, res)
  if (origin) out.headers.set('Access-Control-Allow-Origin', origin)
  out.headers.append('Vary', 'Origin')
  return out
}
