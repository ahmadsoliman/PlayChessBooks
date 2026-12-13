// SPDX-License-Identifier: GPL-3.0-or-later
// Cloudflare Turnstile, the check that the person signing up or in isn't a script. Only when
// VITE_TURNSTILE_SITE_KEY is set at build time; Supabase Auth then needs its token on sign-up,
// sign-in and password reset (docs/accounts.md, "CAPTCHA").
import { useEffect, useRef } from 'react'
import { TURNSTILE_SITE_KEY } from '../lib/turnstile'

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string
  reset(id: string): void
  remove(id: string): void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | null = null

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('no api')))
    s.onerror = () => {
      loading = null
      reject(new Error('Turnstile did not load'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** The widget. `onToken` gets a fresh token, or null when it expires or fails. Changing
 * `resetKey` asks for a new token (each one works once). */
export function Turnstile({
  onToken,
  resetKey,
}: {
  onToken: (token: string | null) => void
  resetKey: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const callback = useRef(onToken)
  useEffect(() => {
    callback.current = onToken
  }, [onToken])

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return
    let gone = false
    loadTurnstile()
      .then((api) => {
        if (gone || !box.current) return
        widget.current = api.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'auto',
          callback: (t: string) => callback.current(t),
          'expired-callback': () => callback.current(null),
          'error-callback': () => callback.current(null),
        })
      })
      .catch(() => callback.current(null))
    return () => {
      gone = true
      if (widget.current) window.turnstile?.remove(widget.current)
      widget.current = null
    }
  }, [])

  useEffect(() => {
    if (resetKey && widget.current) {
      callback.current(null)
      window.turnstile?.reset(widget.current)
    }
  }, [resetKey])

  if (!TURNSTILE_SITE_KEY) return null
  return <div ref={box} className="min-h-[65px]" />
}
