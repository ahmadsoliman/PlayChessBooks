// SPDX-License-Identifier: GPL-3.0-or-later
// The Content-Security-Policy, built from the same settings as the app (VITE_* at build
// time). The build writes it to dist/_headers (Cloudflare) and build/csp.caddy (the Caddy
// image), and `vite preview` sends it too, so the e2e tests run under it.
//   'wasm-unsafe-eval': Stockfish and pdf.js decoders are WebAssembly.
//   style-src 'unsafe-inline': the board and React set inline styles.
//   blob:/data: images: photo previews and the board's piece images.
//   connect-src: the API when it is on another host, and only this app's Supabase project
//     (accounts and the library), so injected script can't send data to another project.
//   challenges.cloudflare.com: the Turnstile check at sign-up, only when it is turned on.
//   *.paddle.com: Paddle.js checkout (script, styles, frame, API, card logos), only when a
//     Paddle client token is set.
//   cloudflareinsights.com: Cloudflare Web Analytics, which Cloudflare adds to every page it
//     serves (its script, and where it sends page loads). It sets no cookies. A copy served
//     elsewhere (Caddy) never loads it, so allowing it there changes nothing.

export interface CspOptions {
  /** VITE_API_BASE: the API's address when it isn't on this site. */
  apiBase?: string
  /** VITE_BOOK_FILES_URL: where readers' PDFs are kept, when it isn't Supabase. */
  bookFilesUrl?: string
  /** VITE_SUPABASE_URL: the project. Without it, any Supabase project (a build for tests). */
  supabaseUrl?: string
  /** VITE_TURNSTILE_SITE_KEY is set: allow Cloudflare Turnstile's script and frame. */
  turnstile?: boolean
  /** VITE_PADDLE_CLIENT_TOKEN is set: allow Paddle.js checkout. */
  paddle?: boolean
}

const TURNSTILE = 'https://challenges.cloudflare.com'
const PADDLE = 'https://*.paddle.com'
const INSIGHTS_SCRIPT = 'https://static.cloudflareinsights.com'
const INSIGHTS = 'https://cloudflareinsights.com'

export function cspFor({
  apiBase,
  bookFilesUrl,
  supabaseUrl,
  turnstile,
  paddle,
}: CspOptions = {}): string {
  const origin = (u?: string) => (u ? ` ${new URL(u).origin}` : '')
  const api = origin(apiBase)
  const files = origin(bookFilesUrl)
  const supabase = supabaseUrl ? origin(supabaseUrl) : ' https://*.supabase.co'
  const pad = paddle ? ` ${PADDLE}` : ''
  const frames = [turnstile && TURNSTILE, paddle && PADDLE].filter(Boolean).join(' ')
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${INSIGHTS_SCRIPT}${turnstile ? ` ${TURNSTILE}` : ''}${pad}`,
    "worker-src 'self'",
    `style-src 'self' 'unsafe-inline'${pad}`,
    `img-src 'self' data: blob:${pad}`,
    "font-src 'self' data:",
    `connect-src 'self' ${INSIGHTS}${api}${files === api ? '' : files}${supabase}${pad}`,
    ...(frames ? [`frame-src ${frames}`] : []),
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

/** The options from the build's environment (VITE_* variables). */
export function cspOptions(env: Record<string, string | undefined>): CspOptions {
  return {
    apiBase: env.VITE_API_BASE || undefined,
    bookFilesUrl: env.VITE_BOOK_FILES_URL || undefined,
    supabaseUrl: env.VITE_SUPABASE_URL || undefined,
    turnstile: Boolean(env.VITE_TURNSTILE_SITE_KEY),
    paddle: Boolean(env.VITE_PADDLE_CLIENT_TOKEN),
  }
}

/** The header line Caddy imports (deploy/Caddyfile: `import csp.caddy`). */
export const caddySnippet = (csp: string) => `header Content-Security-Policy "${csp}"\n`

export const CSP = cspFor()
