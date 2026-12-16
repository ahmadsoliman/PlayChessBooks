// SPDX-License-Identifier: GPL-3.0-or-later
// The "Confirm your email" page's memory and helpers (components/CheckEmailScreen.tsx): which
// address waits for its link, when the last email went out, and the webmail app that fits it.
//
// Kept in sessionStorage: this tab only, gone when it closes, and never in the address bar (so
// the email doesn't end up in history or server logs).

const KEY = 'pcb-check-email'

/** How long to wait between emails. Supabase refuses a new one to the same address sooner. */
export const RESEND_COOLDOWN_S = 60

export interface PendingEmail {
  email: string
  /** When the last confirmation email was sent (ms), or null when none was sent from this tab
   * (e.g. sign-in said the email isn't confirmed yet). */
  sentAt: number | null
  /** Sign-up said the address already has a confirmed account (no email was sent). */
  existing?: boolean
}

export function pendingEmail(): PendingEmail | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as PendingEmail | null
    return p && typeof p.email === 'string' && p.email ? p : null
  } catch {
    return null
  }
}

export function rememberPendingEmail(email: string, sentAt: number | null, existing = false) {
  try {
    const p: PendingEmail = existing ? { email, sentAt, existing } : { email, sentAt }
    sessionStorage.setItem(KEY, JSON.stringify(p))
  } catch {
    // Private mode with storage off: the page still works, it just forgets on reload.
  }
}

export function clearPendingEmail() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // nothing kept
  }
}

/** Seconds left before another email can go out. */
export function secondsLeft(sentAt: number | null, now = Date.now()): number {
  if (sentAt === null) return 0
  return Math.max(0, Math.ceil((sentAt + RESEND_COOLDOWN_S * 1000 - now) / 1000))
}

/** "Please wait 42 seconds" in an error: the wait Supabase asked for, in seconds. */
export function waitFromError(message: string): number | null {
  const m = message.match(/wait (\d+) seconds?/i)
  return m ? Number(m[1]) : null
}

export interface MailApp {
  name: string
  url: string
}

/** What our emails say, for a search that also looks in spam (Gmail's `in:anywhere`). */
const SEARCH = 'from:playchessbooks.site in:anywhere'

/** The webmail for the address's provider, opened at the right place where we can (Gmail
 * searches for our email in every folder, spam included). Null for other providers. */
export function mailAppFor(email: string): MailApp | null {
  const domain = email.split('@')[1]?.trim().toLowerCase() ?? ''
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const q = encodeURIComponent(SEARCH).replace(/%20/g, '+')
    return {
      name: 'Gmail',
      url: `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(email)}#search/${q}`,
    }
  }
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain))
    return { name: 'Outlook', url: 'https://outlook.live.com/mail/0/' }
  if (/^(yahoo|ymail)\.[a-z.]+$/.test(domain))
    return { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' }
  if (domain === 'icloud.com' || domain === 'me.com' || domain === 'mac.com')
    return { name: 'iCloud Mail', url: 'https://www.icloud.com/mail' }
  if (domain === 'proton.me' || domain === 'protonmail.com' || domain === 'pm.me')
    return { name: 'Proton Mail', url: 'https://mail.proton.me/u/0/inbox' }
  return null
}
