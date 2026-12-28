// SPDX-License-Identifier: GPL-3.0-or-later
// Before the page reloads because its code didn't load (lib/chunkReload.ts): throw away saved
// copies of script files that are really the home page. A browser that opened the site while a
// release went out could keep one, in its own cache or in the offline helper's, and a plain
// reload gets the same wrong copy again.

const CODE = /^\/(assets|engine|pdfjs)\//
/** Reload anyway after this long: the page is blank meanwhile. */
const LIMIT_MS = 4000

const isPage = (res: Response) => !!res.headers.get('Content-Type')?.includes('text/html')

/** The app's script and style files that this page asked for, and those the error names. */
function filesOfPage(message: string): Set<string> {
  const links = [
    ...document.querySelectorAll<HTMLLinkElement>('link[rel=modulepreload], link[rel=stylesheet]'),
  ].map((link) => link.href)
  const scripts = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => s.src)
  const named = message.match(/https?:\/\/[^\s'"]+/g) ?? []
  const files = new Set<string>()
  const site = new URL(document.baseURI).origin
  for (const url of [...links, ...scripts, ...named]) {
    try {
      const { origin, pathname } = new URL(url)
      if (origin === site && CODE.test(pathname)) files.add(origin + pathname)
    } catch {
      // Not an address after all.
    }
  }
  return files
}

/** Remove wrong copies from the offline helper's caches, and add their files to the list. */
async function cleanCaches(files: Set<string>): Promise<void> {
  if (typeof caches === 'undefined') return
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    for (const request of await cache.keys()) {
      const { origin, pathname } = new URL(request.url)
      if (!CODE.test(pathname)) continue
      const saved = await cache.match(request)
      if (!saved || !isPage(saved)) continue
      await cache.delete(request)
      files.add(origin + pathname)
    }
  }
}

async function refetch(file: string): Promise<void> {
  if (!isPage(await fetch(file))) return
  // Past the browser's own cache, and read to the end so that it keeps the new copy.
  await (await fetch(file, { cache: 'reload' })).arrayBuffer()
}

/** Resolves once the wrong copies are replaced (or after LIMIT_MS), and never rejects. Null when
 * the page has no files to look at. */
export function repairFiles(message: string): Promise<void> | null {
  const files = filesOfPage(message)
  if (files.size === 0) return null
  const repair = cleanCaches(files)
    .catch(() => {})
    .then(() => Promise.allSettled([...files].map(refetch)))
  const limit = new Promise((done) => setTimeout(done, LIMIT_MS))
  return Promise.race([repair, limit]).then(() => {})
}
