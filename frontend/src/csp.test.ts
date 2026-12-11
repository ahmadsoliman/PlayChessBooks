// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import caddy from '../../deploy/Caddyfile?raw'
import { CSP } from '../csp.config'

describe('Content-Security-Policy', () => {
  it('is the same in production (Caddy) and in vite preview (e2e)', () => {
    expect(caddy).toContain(`Content-Security-Policy "${CSP}"`)
  })

  it('allows no inline scripts and no eval', () => {
    const script = CSP.split('; ').find((d) => d.startsWith('script-src'))
    expect(script).toBe("script-src 'self' 'wasm-unsafe-eval'")
  })
})
