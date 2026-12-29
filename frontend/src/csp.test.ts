// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import caddy from '../../deploy/Caddyfile?raw'
import { CSP, caddySnippet, cspFor, cspOptions } from '../csp.config'

const directive = (csp: string, name: string) =>
  csp.split('; ').find((d) => d.startsWith(`${name} `))

describe('Content-Security-Policy', () => {
  it('reaches Caddy from the build (the same policy as dist/_headers)', () => {
    expect(caddy).toContain('import /etc/caddy/csp.caddy')
    expect(caddy).not.toContain('Content-Security-Policy "')
    expect(caddySnippet(CSP)).toBe(`header Content-Security-Policy "${CSP}"\n`)
  })

  it('allows no inline scripts and no eval, only Cloudflare Web Analytics from outside', () => {
    expect(directive(CSP, 'script-src')).toBe(
      "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com",
    )
    expect(directive(CSP, 'connect-src')).toContain('https://cloudflareinsights.com')
  })

  it('allows only this app’s Supabase project and API', () => {
    const csp = cspFor(
      cspOptions({
        VITE_API_BASE: 'https://api.example.run.app/',
        VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co',
      }),
    )
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://cloudflareinsights.com https://api.example.run.app https://abcdefgh.supabase.co",
    )
    expect(directive(csp, 'frame-src')).toBeUndefined()
  })

  it('allows the book files’ address, once when the API is there too', () => {
    const connect = (env: Record<string, string>) =>
      directive(
        cspFor(cspOptions({ VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co', ...env })),
        'connect-src',
      )
    const files = 'https://api.example.site'
    expect(connect({ VITE_BOOK_FILES_URL: files, VITE_API_BASE: files })).toBe(
      "connect-src 'self' https://cloudflareinsights.com https://api.example.site https://abcdefgh.supabase.co",
    )
    expect(connect({ VITE_BOOK_FILES_URL: files })).toContain(` ${files} `)
  })

  it('allows Cloudflare Turnstile only when a site key is set', () => {
    const csp = cspFor(cspOptions({ VITE_TURNSTILE_SITE_KEY: '0x4AAA' }))
    expect(directive(csp, 'script-src')).toBe(
      "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://challenges.cloudflare.com",
    )
    expect(directive(csp, 'frame-src')).toBe('frame-src https://challenges.cloudflare.com')
  })

  it('allows Paddle checkout only when a Paddle client token is set', () => {
    expect(CSP).not.toContain('paddle.com')
    const csp = cspFor(
      cspOptions({ VITE_PADDLE_CLIENT_TOKEN: 'test_abc', VITE_TURNSTILE_SITE_KEY: '0x4AAA' }),
    )
    expect(directive(csp, 'script-src')).toBe(
      "script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://challenges.cloudflare.com https://*.paddle.com",
    )
    expect(directive(csp, 'frame-src')).toBe(
      'frame-src https://challenges.cloudflare.com https://*.paddle.com',
    )
    expect(directive(csp, 'connect-src')).toContain('https://*.paddle.com')
  })
})
