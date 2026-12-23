// SPDX-License-Identifier: GPL-3.0-or-later
// Where a new reader came from, saved once on the new account (user_metadata.signup_source) so
// the site's owner can see which video, post or site brought it:
// - the utm_* fields and `ref` of the address the visit started on (a /yt, /tt, /ig, /th or /x
//   short link, or Product Hunt's `?ref=producthunt`);
// - `referrer`: the site the visit came from, as a short name ("producthunt", "google", "reddit")
//   or its host name, from the browser's referrer. Only the site, never the page;
// - `landing`: the first page of the visit ("/", "/sample", "/games/opera-game"), without its
//   query, and with a lesson's or book's id left out;
// - `heard`: the reader's own answer to "Where did you hear about PlayChessBooks?" on the sign-up
//   screen, if they gave one (one of HEARD_OPTIONS). It catches what links can't tag, such as a
//   friend's tip or a video watched on one device and signed up from on another.
// Kept only in memory while the page is open (no cookie, no storage) and passed along through
// sign-up. A visit with none of the first two still saves its landing page, so an account with
// no `signup_source` at all was made before this was saved.
const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref'] as const
type Key = (typeof KEYS)[number] | 'referrer' | 'landing' | 'heard'
export type SignupSource = Partial<Record<Key, string>>

/** Short, plain values only: anything else in the address is ignored. */
const clean = (v: string | null) => (v && /^[\w.~+-]{1,80}$/.test(v) ? v : null)

/** A page's path, cut to what says which page it is. */
export function cleanPath(path: string | null): string | null {
  if (!path) return null
  let p = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  // A lesson's or book's own id says nothing about where a reader came from.
  p = p.replace(/^\/(lesson|book)\/.*$/, '/$1')
  return /^\/[\w./~+-]{0,79}$/.test(p) && !p.includes('..') ? p : null
}

/** Sites people often arrive from, by a short name that matches their utm_source or ref. */
const SITES: [RegExp, string][] = [
  [/(^|\.)producthunt\.com$/, 'producthunt'],
  [/^(t\.co|(.+\.)?x\.com|(.+\.)?twitter\.com)$/, 'x'],
  [/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)yahoo\.com$/, 'yahoo'],
  [/(^|\.)reddit\.com$/, 'reddit'],
  [/^news\.ycombinator\.com$/, 'hackernews'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)(facebook\.com|fb\.com)$/, 'facebook'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)lichess\.org$/, 'lichess'],
  [/(^|\.)chess\.com$/, 'chesscom'],
  [/(^|\.)github\.com$/, 'github'],
  [/(^|\.)chatgpt\.com$/, 'chatgpt'],
  [/(^|\.)perplexity\.ai$/, 'perplexity'],
]

/** The answers to "Where did you hear about PlayChessBooks?", as saved and as shown. */
export const HEARD_OPTIONS = [
  ['tiktok', 'TikTok'],
  ['youtube', 'YouTube'],
  ['instagram', 'Instagram'],
  ['x', 'X (Twitter)'],
  ['threads', 'Threads'],
  ['reddit', 'Reddit'],
  ['producthunt', 'Product Hunt'],
  ['chess-site', 'Lichess or Chess.com'],
  ['search', 'Google or another search engine'],
  ['friend', 'A friend, coach or club'],
  ['other', 'Somewhere else'],
] as const
const HEARD = new Set<string>(HEARD_OPTIONS.map(([value]) => value))
const cleanHeard = (v: string | null) => (v && HEARD.has(v) ? v : null)

/** The site a referrer address belongs to, or null for this site itself and anything odd. */
export function referrerSite(referrer: string, ownHost: string): string | null {
  let url: URL
  try {
    url = new URL(referrer)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (!host || host === ownHost.toLowerCase().replace(/^www\./, '')) return null
  for (const [re, name] of SITES) if (re.test(host)) return name
  return clean(host)
}

function fromQuery(query: URLSearchParams): SignupSource | null {
  const out: SignupSource = {}
  for (const k of KEYS) {
    const v = clean(query.get(k))
    if (v) out[k] = v
  }
  return Object.keys(out).length ? out : null
}

/** Where a visit started: its address's fields, the referring site and its first page. */
export function sourceOfVisit(
  search: string,
  path: string,
  referrer: string,
  ownHost: string,
): SignupSource {
  const out: SignupSource = fromQuery(new URLSearchParams(search)) ?? {}
  const site = referrerSite(referrer, ownHost)
  if (site) out.referrer = site
  out.landing = cleanPath(path) ?? '/'
  return out
}

let first: SignupSource | null =
  typeof window === 'undefined'
    ? null
    : sourceOfVisit(
        window.location.search,
        window.location.pathname,
        document.referrer,
        window.location.hostname,
      )

let heard: string | null = null

/** The reader's answer on the sign-up screen; null (or anything not in HEARD_OPTIONS) clears it. */
export function setHeard(value: string | null) {
  heard = cleanHeard(value)
}

const withHeard = (source: SignupSource | null): SignupSource | null =>
  heard ? { ...(source ?? {}), heard } : source

/** The source this visit arrived with, or, given `query`, the one carried in it through a
 * redirect (sourceParams). */
export function readSource(query?: URLSearchParams): SignupSource | null {
  if (!query) return withHeard(first)
  const out = fromQuery(query) ?? {}
  const site = clean(query.get('referrer'))
  if (site) out.referrer = site
  const answer = cleanHeard(query.get('heard'))
  if (answer) out.heard = answer
  const landing = cleanPath(query.get('landing'))
  if (landing) out.landing = landing
  return Object.keys(out).length ? out : null
}

/** The source as address fields, to carry through a redirect. */
export function sourceParams(): Record<string, string> {
  return { ...(withHeard(first) ?? {}) } as Record<string, string>
}

/** For tests. */
export function resetSource(search: string, path = '/', referrer = '', ownHost = 'localhost') {
  first = sourceOfVisit(search, path, referrer, ownHost)
  heard = null
}
