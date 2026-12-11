// SPDX-License-Identifier: GPL-3.0-or-later
// The Content-Security-Policy. Production sends it from deploy/Caddyfile; `vite preview` sends
// the same one so the e2e tests run under it. src/csp.test.ts checks the two match.
//   'wasm-unsafe-eval': Stockfish and pdf.js decoders are WebAssembly.
//   style-src 'unsafe-inline': the board and React set inline styles.
//   blob:/data: images: photo previews and the board's piece images.
//   connect-src *.supabase.co: accounts and the library (Supabase Auth, Data API, Storage).
/** The policy, with `apiBase`'s origin allowed for fetch when the API is on another host. */
export function cspFor(apiBase?: string): string {
  const api = apiBase ? ` ${new URL(apiBase).origin}` : ''
  return directives(`connect-src 'self'${api} https://*.supabase.co`)
}

const directives = (connect: string) =>
  [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    connect,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

export const CSP = cspFor()
