// SPDX-License-Identifier: GPL-3.0-or-later
// After `vite build`: writes each public content page as static HTML into dist/ (dist/games/
// opera-game.html is served at /games/opera-game), plus sitemap.xml, robots.txt and llms.txt.
// The pages come from build/prerender/prerender.mjs (vite.prerender.config.ts).
//
// SITE_URL (e.g. https://playchessbooks.site) makes the canonical, sitemap and preview links
// absolute; it defaults to the hosted site.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// React's production build: smaller HTML, and no development warnings written into the page.
process.env.NODE_ENV = 'production'
const { llms, prerender } = await import('../build/prerender/prerender.mjs')

const SITE = (process.env.SITE_URL || 'https://playchessbooks.site').replace(/\/$/, '')
const DIST = 'dist'
// The app's empty page from `vite build`. Writing the landing page replaces dist/index.html, so a
// copy is kept for running this script again without a new build.
const SHELL_COPY = join('build', 'shell.html')
let shell = readFileSync(join(DIST, 'index.html'), 'utf8')
if (shell.includes('id="prerendered"')) shell = readFileSync(SHELL_COPY, 'utf8')
else {
  mkdirSync('build', { recursive: true })
  writeFileSync(SHELL_COPY, shell)
}

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Sets a <meta> tag's content, adding the tag when the shell has none. */
function setMeta(html, attr, key, value) {
  const re = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`)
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
  html = setMeta(html, 'property', 'og:image:alt', meta.title)
  html = setMeta(html, 'property', 'og:url', url)
  html = setMeta(html, 'property', 'og:type', meta.ogType)
  const head = [
    `<link rel="canonical" href="${url}" />`,
    // Where AI tools find the file about the whole site (https://llmstxt.org).
    '<link rel="describedby" type="text/markdown" href="/llms.txt" />',
  ]
  // JSON-LD is data, not a script that runs, so the Content-Security-Policy doesn't apply.
  for (const data of meta.jsonLd)
    head.push(
      `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
    )
  html = html.replace('</head>', `    ${head.join('\n    ')}\n  </head>`)
  if (!meta.html) return html
  // The page itself, shown until the app starts and takes over (App and ContentShell remove
  // it); prerender-guard.js removes it at once when the address is another page.
  return html.replace(
    '<div id="root"></div>',
    `<div id="prerendered" data-path="${meta.path}">${meta.html}</div>\n    <script src="/prerender-guard.js"></script>\n    <div id="root"></div>`,
  )
}

const pages = prerender(SITE)
for (const meta of pages) {
  // The landing page is index.html: Cloudflare serves it at / and for every address it has no
  // file for (the app's own screens), so its static copy carries a guard.
  const file = join(DIST, meta.path === '/' ? 'index.html' : `${meta.path.slice(1)}.html`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, page(meta))
}

writeFileSync(
  join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
    .map((p) => `  <url><loc>${SITE}${p.path}</loc></url>`)
    .join('\n')}\n</urlset>\n`,
)
// The app's own screens need an account and say noindex once they load (src/lib/pageMeta.ts);
// these are the ones never worth fetching.
const PRIVATE = [
  '/api/',
  '/library',
  '/lesson/',
  '/book/',
  '/account',
  '/import',
  '/board',
  '/analysis',
  '/shared-group',
  '/auth/',
  '/check-email',
]
writeFileSync(
  join(DIST, 'robots.txt'),
  `User-agent: *\n${PRIVATE.map((p) => `Disallow: ${p}`).join('\n')}\n\nSitemap: ${SITE}/sitemap.xml\n`,
)
writeFileSync(join(DIST, 'llms.txt'), llms(SITE))
console.log(`prerender: ${pages.length} pages, sitemap.xml, robots.txt, llms.txt`)
