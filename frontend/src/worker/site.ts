// SPDX-License-Identifier: GPL-3.0-or-later
// The site's Worker (wrangler.jsonc). Cloudflare serves the built files itself and runs this
// only for an address with no file.
//
// An app route such as /library gets index.html. A script file must not: while a release goes
// out, a browser can ask for a new file before it is there, and dist/_headers tells browsers to
// keep everything under /assets/ for a year. With the home page kept under a script's name, the
// screens that need that script stayed broken after a reload.

type Env = { ASSETS: { fetch(request: Request): Promise<Response> } }

/** Where the build puts script files and what they load. */
const CODE = /^\/(assets|engine|pdfjs)\//

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const found = await env.ASSETS.fetch(request)
    const { pathname } = new URL(request.url)
    // index.html in place of the file (not_found_handling in wrangler.jsonc).
    if (!CODE.test(pathname) || !found.headers.get('Content-Type')?.includes('text/html'))
      return found
    return new Response('Not found\n', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  },
}
