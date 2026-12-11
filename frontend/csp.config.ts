// SPDX-License-Identifier: GPL-3.0-or-later
// The Content-Security-Policy. Production sends it from deploy/Caddyfile; `vite preview` sends
// the same one so the e2e tests run under it. src/csp.test.ts checks the two match.
//   'wasm-unsafe-eval': Stockfish and pdf.js decoders are WebAssembly.
//   style-src 'unsafe-inline': the board and React set inline styles.
//   blob:/data: images: photo previews and the board's piece images.
//   connect-src *.supabase.co: accounts and the library (Supabase Auth, Data API, Storage).
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')
