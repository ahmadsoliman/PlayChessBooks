// SPDX-License-Identifier: GPL-3.0-or-later
// Where a new reader came from (a video's /yt link, a shared page): the utm_* fields and `ref`
// of the address they arrived on. Kept only in memory while the page is open (no cookie, no
// storage), passed along through sign-up, and saved once on the new account
// (user_metadata.signup_source) so the site's owner can see which video or page brought it.
const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'] as const
type Key = (typeof KEYS)[number]
export type SignupSource = Partial<Record<Key, string>>

/** Short, plain values only: anything else in the address is ignored. */
const clean = (v: string | null) => (v && /^[\w.~+-]{1,80}$/.test(v) ? v : null)

function fromQuery(query: URLSearchParams): SignupSource | null {
  const out: SignupSource = {}
  for (const k of KEYS) {
    const v = clean(query.get(k))
    if (v) out[k] = v
  }
  return Object.keys(out).length ? out : null
}

let first: SignupSource | null =
  typeof window === 'undefined' ? null : fromQuery(new URLSearchParams(window.location.search))

/** The source this visit arrived with, or the one in `query` when given. */
export function readSource(query?: URLSearchParams): SignupSource | null {
  return query ? fromQuery(query) : first
}

/** The source as address fields, to carry through a redirect. */
export function sourceParams(): Record<string, string> {
  return { ...(first ?? {}) } as Record<string, string>
}

/** For tests. */
export function resetSource(search: string) {
  first = fromQuery(new URLSearchParams(search))
}
