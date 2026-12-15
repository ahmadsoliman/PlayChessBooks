// SPDX-License-Identifier: GPL-3.0-or-later
// After `vite build`: writes each public content page as static HTML into dist/ (dist/games/
// opera-game.html is served at /games/opera-game), plus sitemap.xml and robots.txt. The pages
// come from build/prerender/prerender.mjs (vite.prerender.config.ts).
//
// SITE_URL (e.g. https://playchessbooks.site) makes the canonical, sitemap and preview links
// absolute; it defaults to the hosted site.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { prerender } from '../build/prerender/prerender.mjs'

const SITE = (process.env.SITE_URL || 'https://playchessbooks.site').replace(/\/$/, '')
const DIST = 'dist'
const shell = readFileSync(join(DIST, 'index.html'), 'utf8')

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Sets a <meta> tag's content, adding the tag when the shell has none. */
function setMeta(html, attr, key, value) {
  const re = new RegExp(`<meta ${attr}="${key}" content="[^"]*"\\s*/?>`)
  const tag = `<meta ${attr}="${key}" content="${esc(value)}" />`
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n  </head>`)
}

function page(meta) {
  const url = `${SITE}${meta.path}`
  let html = shell.replace(/<title>[^<]*<\/title>/, `<title>${esc(meta.title)}</title>`)
  html = setMeta(html, 'name', 'description', meta.description)
  html = setMeta(html, 'property', 'og:title', meta.title)
  html = setMeta(html, 'property', 'og:description', meta.description)
  html = setMeta(html, 'property', 'og:image', `${SITE}${meta.image}`)
  html = setMeta(html, 'property', 'og:url', url)
  html = setMeta(html, 'property', 'og:type', 'article')
  html = html.replace('</head>', `    <link rel="canonical" href="${url}" />\n  </head>`)
  // The page itself, shown until the app starts and takes over (ContentShell removes it).
  return html.replace(
    '<div id="root"></div>',
    `<div id="prerendered">${meta.html}</div>\n    <div id="root"></div>`,
  )
}

const pages = prerender()
for (const meta of pages) {
  const file = join(DIST, `${meta.path.slice(1)}.html`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, page(meta))
}

const PUBLIC = ['/', '/pricing', '/sample', '/about', '/terms', '/privacy', '/refunds']
const urls = [...PUBLIC, ...pages.map((p) => p.path)]
writeFileSync(
  join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${SITE}${u === '/' ? '/' : u}</loc></url>`)
    .join('\n')}\n</urlset>\n`,
)
writeFileSync(
  join(DIST, 'robots.txt'),
  `User-agent: *\nDisallow: /api/\nDisallow: /library\nDisallow: /lesson/\nDisallow: /book/\nDisallow: /account\n\nSitemap: ${SITE}/sitemap.xml\n`,
)
console.log(`prerender: ${pages.length} pages, sitemap.xml, robots.txt`)
