// SPDX-License-Identifier: GPL-3.0-or-later
// The page's <head> for search engines, kept in step as the app moves between screens: title,
// description, canonical address and robots rule. The build writes the same tags into the static
// HTML of the public pages (scripts/prerender.mjs); this covers what the app shows after that,
// and keeps screens that need an account, and unknown addresses, out of search results.

export interface Head {
  title: string
  description?: string
  /** The page's own address (path), for the canonical link. None: no canonical link. */
  path?: string
  /** Ask search engines not to list this page. */
  noindex?: boolean
}

/** The site's address for canonical links: this page's own origin. */
const origin = () => window.location.origin

function metaTag(attr: 'name' | 'property', key: string): HTMLMetaElement {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  return el
}

export function setHead({ title, description, path, noindex }: Head) {
  document.title = title
  if (description) {
    metaTag('name', 'description').content = description
    metaTag('property', 'og:description').content = description
  }
  metaTag('property', 'og:title').content = title

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (path) {
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.href = `${origin()}${path}`
    metaTag('property', 'og:url').content = `${origin()}${path}`
  } else canonical?.remove()

  if (noindex) metaTag('name', 'robots').content = 'noindex'
  else document.head.querySelector('meta[name="robots"]')?.remove()
}
