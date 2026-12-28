// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import worker from './site'

/** Answers like Cloudflare's static assets with "single-page-application". */
function get(path: string, files: Record<string, string> = {}): Promise<Response> {
  const ASSETS = {
    fetch: async (request: Request) =>
      new Response('body', {
        headers: {
          'Content-Type': files[new URL(request.url).pathname] ?? 'text/html',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      }),
  }
  return worker.fetch(new Request(`https://playchessbooks.site${path}`), { ASSETS })
}

describe('the site Worker', () => {
  it.each(['/assets/MiniBoard-abc123.js', '/engine/stockfish.js', '/pdfjs/wasm/openjpeg.wasm'])(
    'says that %s is missing, and that nothing should keep that answer',
    async (path) => {
      const res = await get(path)
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('Content-Type')).toContain('text/plain')
    },
  )

  it('passes on a file that is there', async () => {
    const res = await get('/assets/a.js', { '/assets/a.js': 'text/javascript' })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/javascript')
    expect(res.headers.get('Cache-Control')).toContain('immutable')
  })

  it.each(['/library', '/lesson/123', '/book/assets/1'])('serves the app on %s', async (path) => {
    const res = await get(path)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/html')
  })
})
