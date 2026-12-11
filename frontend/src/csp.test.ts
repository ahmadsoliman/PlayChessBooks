// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import caddy from '../../deploy/Caddyfile?raw'
import { CSP, cspFor } from '../csp.config'

describe('Content-Security-Policy', () => {
  it('is the same in production (Caddy) and in vite preview (e2e)', () => {
    expect(caddy).toContain(`Content-Security-Policy "${CSP}"`)
  })

  it('allows no inline scripts and no eval', () => {
    const script = CSP.split('; ').find((d) => d.startsWith('script-src'))
    expect(script).toBe("script-src 'self' 'wasm-unsafe-eval'")
  })

  it('allows the API origin when the API is on another host (Cloudflare Pages + Cloud Run)', () => {
    const connect = cspFor('https://api.example.run.app/')
      .split('; ')
      .find((d) => d.startsWith('connect-src'))
    expect(connect).toBe("connect-src 'self' https://api.example.run.app https://*.supabase.co")
  })
})
