// SPDX-License-Identifier: GPL-3.0-or-later
// The frame of the public pages for new readers (famous games, openings, books, the quiz). They
// are also rendered to static HTML at build time (src/prerender.tsx), so nothing here may touch
// the browser while rendering: the header comes from HeaderSlot (the app's TopBar in the
// browser, a plain header in the build).
import { useContext, useEffect, type ReactNode } from 'react'
import { setHead, type Head } from '../../lib/head'
import { Link } from '../TopBar'
import { HeaderSlot } from './headerSlot'

export const PRIMARY =
  'inline-flex items-center justify-center rounded-full bg-primary px-6 py-3 font-semibold text-on-primary shadow-lift hover:bg-primary-hover'
export const SECONDARY =
  'inline-flex items-center justify-center rounded-full border border-line bg-surface px-6 py-3 font-semibold text-ink hover:border-ink-soft'
export const CARD =
  'block rounded-2xl border border-line bg-surface p-5 shadow-lift transition-colors hover:border-ink-soft'

const NAV = 'rounded-full px-3 py-2 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink'

/** The header the build writes into the static HTML; the app swaps in its own. */
export function StaticHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-x-1 px-3 py-2 sm:px-5">
        <Link
          to="/"
          aria-label="PlayChessBooks home"
          className="inline-flex items-center gap-2 font-book text-lg font-semibold tracking-tight text-ink"
        >
          <span aria-hidden="true" className="logo-mark h-9 w-12" />
          <span className="hidden sm:inline">PlayChessBooks</span>
        </Link>
        <nav className="ml-auto flex items-center gap-0.5" aria-label="Main">
          <Link to="/pricing" className={NAV}>
            Pricing
          </Link>
          <Link to="/about" className={NAV}>
            About
          </Link>
          <Link to="/login" className={NAV}>
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  )
}

const FOOTER: [string, string][] = [
  ['/games', 'Famous games'],
  ['/openings', 'Openings'],
  ['/chess-books', 'Classic chess books'],
  ['/free-books', 'Free chess books'],
  ['/quiz', 'Which book fits you?'],
  ['/pricing', 'Pricing'],
  ['/about', 'About'],
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
]

export function ContentFooter() {
  return (
    <footer className="border-t border-line-soft">
      <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-6 text-sm text-ink-soft">
        <span>PlayChessBooks, GPL-3.0</span>
        {FOOTER.map(([to, label]) => (
          <Link key={to} to={to} className="hover:text-ink">
            {label}
          </Link>
        ))}
      </div>
    </footer>
  )
}

/** Breadcrumbs above the page title: [path, label] pairs, the last one being this page. */
export function Crumbs({ trail }: { trail: [string, string][] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-ink-soft">
      <ol className="flex flex-wrap items-center gap-1.5">
        {trail.map(([to, label], i) => (
          <li key={to} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true">/</span>}
            {i === trail.length - 1 ? (
              <span aria-current="page">{label}</span>
            ) : (
              <Link to={to} className="hover:text-ink hover:underline">
                {label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/** Removes the build's static copy of the page (scripts/prerender.mjs), showing the app. */
function dropPrerendered() {
  document.getElementById('prerendered')?.remove()
}

export function ContentShell({ head, children }: { head: Head; children: ReactNode }) {
  const header = useContext(HeaderSlot) ?? <StaticHeader />
  // In the app, keep the title, description and canonical link in step when moving between pages.
  const { title, description, path, noindex } = head
  useEffect(() => {
    setHead({ title, description, path, noindex })
  }, [title, description, path, noindex])
  // The build's static copy of this page stays on screen until this one is ready.
  useEffect(dropPrerendered, [])
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
      {header}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-16 sm:px-5">{children}</main>
      <ContentFooter />
    </div>
  )
}

/** The offer at the end of every page: bring your own books. */
export function OwnBooksOffer() {
  return (
    <section className="mt-16 rounded-2xl border border-line bg-surface p-6 shadow-lift sm:p-8">
      <h2 className="font-book text-2xl font-semibold tracking-tight">
        Play through your own chess books like this
      </h2>
      <p className="mt-3 max-w-prose leading-relaxed text-ink-soft">
        Open a PDF of a book you own or photograph a page, and PlayChessBooks turns it into a lesson
        on a real board: the author’s moves, every variation, and Guess the move. A free account
        opens your PDFs, analyzes and plays any position, and turns 3 pages into lessons. No card
        needed.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/signup?next=%2Flibrary" className={PRIMARY}>
          Start free
        </Link>
        <Link to="/pricing" className={SECONDARY}>
          What’s free
        </Link>
      </div>
    </section>
  )
}
