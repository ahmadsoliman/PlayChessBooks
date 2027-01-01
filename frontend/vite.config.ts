// SPDX-License-Identifier: GPL-3.0-or-later
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { caddySnippet, cspFor, cspOptions } from './csp.config.ts'

// Link previews (Open Graph, X/Twitter). Most sites need an absolute image URL, so the build
// takes the public address from SITE_URL (e.g. https://chess.example.com); without it the
// image path is relative, which some sites still show.
function linkPreview(): Plugin {
  const site = (process.env.SITE_URL ?? '').replace(/\/$/, '')
  const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({
    tag: 'meta',
    attrs,
    injectTo: 'head',
  })
  const title = 'PlayChessBooks: play through your chess books'
  const description =
    'Photograph a chess book page and turn it into an interactive lesson: step through the ' +
    "author's variations, guess the moves, and play the position against the computer."
  return {
    name: 'link-preview',
    transformIndexHtml: () => [
      meta({ property: 'og:type', content: 'website' }),
      meta({ property: 'og:site_name', content: 'PlayChessBooks' }),
      meta({ property: 'og:title', content: title }),
      meta({ property: 'og:description', content: description }),
      meta({ property: 'og:image', content: `${site}/og-image.png` }),
      meta({ property: 'og:image:width', content: '1200' }),
      meta({ property: 'og:image:height', content: '630' }),
      meta({ property: 'og:image:alt', content: 'A chess lesson from a book page on the board' }),
      ...(site ? [meta({ property: 'og:url', content: `${site}/` })] : []),
      meta({ name: 'twitter:card', content: 'summary_large_image' }),
    ],
  }
}

// Response headers for Cloudflare (dist/_headers), the same ones deploy/Caddyfile sends. The
// CSP also goes to build/csp.caddy, which the Caddy image imports (deploy/web.Dockerfile).
// Other hosts ignore the files. https://developers.cloudflare.com/pages/configuration/headers/
function pagesHeaders(csp: string): Plugin {
  const rules: Record<string, string[]> = {
    '/*': [
      `Content-Security-Policy: ${csp}`,
      'Strict-Transport-Security: max-age=31536000',
      'X-Content-Type-Options: nosniff',
      'Referrer-Policy: strict-origin-when-cross-origin',
      'Permissions-Policy: camera=(self), microphone=(), geolocation=()',
    ],
    '/assets/*': ['Cache-Control: public, max-age=31536000, immutable'],
    // Cloudflare names no character set for a .txt file, and this one has names such as Réti.
    '/llms.txt': ['Content-Type: text/plain; charset=utf-8'],
    // The workers.dev address and pull request previews show the same site: only the site's own
    // domain should be in search results.
    'https://:worker.:account.workers.dev/*': ['X-Robots-Tag: noindex'],
    ...Object.fromEntries(
      ['/', '/index.html', '/sw.js', '/manifest.webmanifest'].map((p) => [
        p,
        ['Cache-Control: no-cache'],
      ]),
    ),
  }
  const source = Object.entries(rules)
    .map(([path, headers]) => [path, ...headers.map((h) => `  ${h}`)].join('\n'))
    .join('\n')
  return {
    name: 'pages-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: `${source}\n` })
    },
    closeBundle() {
      mkdirSync('build', { recursive: true })
      writeFileSync('build/csp.caddy', caddySnippet(csp))
    },
  }
}

/** For the browser tests (playwright.config.ts), which run without the API: answers "is the
 * coach on?" (GET /coach, asked on every lesson page) with no. Without this each of those pages
 * was sent on to a server that isn't there, and logged a connection error. Tests of the coach
 * answer the question themselves (page.route), before it gets here. */
function e2eApi(): Plugin {
  return {
    name: 'e2e-api',
    configurePreviewServer(server) {
      if (!process.env.E2E) return
      server.middlewares.use('/api/v1/coach', (req, res, next) => {
        if (req.method !== 'GET') return next()
        res.setHeader('Content-Type', 'application/json')
        res.end('{"enabled":false}')
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // VITE_* from .env files and the environment, as the app itself sees them.
  const csp = cspFor(cspOptions(loadEnv(mode, process.cwd(), 'VITE_')))
  // Which build an error report came from (lib/errorReport.ts): the commit Cloudflare or
  // GitHub Actions builds.
  const release = (process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? '').slice(0, 12)
  return {
    define: { __RELEASE__: JSON.stringify(release) },
    plugins: [
      react(),
      linkPreview(),
      pagesHeaders(csp),
      e2eApi(),
      tailwindcss(),
      // Installable app (PRD: PWA from the start). The service worker caches the app shell and
      // the engine, so a signed-in library opens offline too (lib/offlineRepo.ts keeps the
      // data). The API is never cached.
      VitePWA({
        registerType: 'autoUpdate',
        // src/lib/serviceWorker.ts registers sw.js itself, so a refused registration is caught
        // rather than reported as an error.
        injectRegister: false,
        includeAssets: ['favicon.svg', 'favicon.ico', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'PlayChessBooks',
          short_name: 'ChessBooks',
          description: 'Turn chess book pages into interactive lessons.',
          theme_color: '#eceff5',
          background_color: '#eceff5',
          display: 'standalone',
          start_url: '/library',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icons/maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,webp,wasm}'],
          // The PDF viewer (pdf.js, its worker and decoders) loads only when a book is opened.
          // Stockfish (about 1.9 MB) is not precached either, so a first visit to the landing
          // page stays light; it is cached the first time a lesson starts the engine.
          globIgnores: [
            'pdfjs/**',
            'assets/pdf*.js',
            'assets/pdf*.mjs',
            'engine/**',
            'og-image.png',
            'brand/logo-wordmark.webp',
          ],
          // A new version takes over as soon as it is downloaded, instead of waiting until every
          // tab of the site is closed. The plugin sets these two for autoUpdate only when it
          // also registers the worker (injectRegister).
          skipWaiting: true,
          clientsClaim: true,
          // Pages come from the network first, so a normal refresh shows the version that is
          // live. The saved copy (index.html) is for no connection, or none that answers in
          // time. Hence no fallback route and no directory index: both would answer from the
          // saved copy first. Pages aren't cached here: one from an older version would ask for
          // script files that are gone.
          navigateFallback: null,
          directoryIndex: '',
          runtimeCaching: [
            {
              // These functions are copied into sw.js, so they can't use anything from this file.
              // Left to the browser: the API, files such as sitemap.xml and robots.txt (opened
              // directly, they must not show the app's landing page), and the short links (/yt,
              // /tt, /ig, /th, /x), which Cloudflare redirects (public/_redirects).
              urlPattern: ({ request, url, sameOrigin }) =>
                sameOrigin &&
                request.mode === 'navigate' &&
                !/^\/api\//.test(url.pathname) &&
                !/^\/(yt|tt|ig|th|x)(\/|$)/.test(url.pathname) &&
                !/\/[^/]+\.(?!html$)[a-z0-9]+$/i.test(url.pathname),
              // Workbox's own strategies can't do this: without a cached page, NetworkFirst
              // keeps waiting for the network after its timeout.
              handler: async ({ request }) => {
                const network = fetch(request)
                // The saved copy's address ends in ?__WB_REVISION__=...
                const saved = () => caches.match('/index.html', { ignoreSearch: true })
                const late = new Promise((done) => setTimeout(done, 4000)).then(saved)
                try {
                  return (await Promise.race([network, late])) ?? (await network)
                } catch {
                  return (await saved()) ?? Response.error()
                }
              },
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/engine/'),
              handler: 'CacheFirst',
              options: { cacheName: 'engine', expiration: { maxEntries: 8 } },
            },
          ],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        },
      }),
    ],
    preview: {
      headers: { 'Content-Security-Policy': csp },
    },
    server: {
      host: true,
      proxy: {
        '/api': process.env.API_URL ?? 'http://localhost:8000',
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['src/test-setup.ts'],
    },
  }
})
