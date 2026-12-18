// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, type ReactNode } from 'react'
import { useAuth } from '../lib/auth'
import { keepInView } from '../lib/keepInView'
import { navigate, useRoute } from '../lib/router'
import { ThemeToggle } from './ThemeToggle'
import { initials } from '../lib/initials'

export function Link({
  to,
  children,
  className,
  title,
  'aria-label': label,
  'aria-current': current,
}: {
  to: string
  children: ReactNode
  className?: string
  title?: string
  'aria-label'?: string
  'aria-current'?: 'page'
}) {
  return (
    <a
      href={to}
      title={title}
      aria-label={label}
      aria-current={current}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(to)
      }}
    >
      {children}
    </a>
  )
}

/** The open-book mark and name, used in every header. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      aria-label="PlayChessBooks home"
      className="group inline-flex items-center gap-2 rounded-md font-book text-lg font-semibold tracking-tight text-ink"
    >
      <span
        aria-hidden="true"
        className="logo-mark h-9 w-12 transition-transform duration-300 ease-[var(--ease-snap)] group-hover:-rotate-6"
      />
      <span className={compact ? 'hidden sm:inline' : ''}>PlayChessBooks</span>
    </Link>
  )
}

export const NAV_LINK =
  'rounded-full px-3 py-2 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink'

/** The app's tools, in the header's Tools menu on every signed-in screen (PRD §25.1). */
const TOOLS: { to: string; label: string; note?: string; title?: string }[] = [
  { to: '/play', label: 'Play vs Stockfish', title: 'Play a full game against the computer' },
  { to: '/analysis', label: 'Analyze', title: 'Analyse from the starting position' },
  {
    to: '/board',
    label: 'Set up position',
    note: '(with image)',
    title: 'Set up a position or upload a board image',
  },
  { to: '/import', label: 'Upload a book page' },
  { to: '/book', label: 'Open a PDF book' },
]

/**
 * Header of the library, import, set up and about screens. Signed in, the Library and the
 * Tools menu sit next to the logo, and the account is a circle with its initials on the right.
 * Signed-out screens show none of the tools. The landing page (`landing`) links only the
 * Library, and only when signed in.
 */
export function TopBar({ children, landing = false }: { children?: ReactNode; landing?: boolean }) {
  const signedIn = useAuth().status === 'signedIn'
  const tools = signedIn && !landing
  return (
    <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-x-1 px-3 py-2 sm:px-5">
        <Logo compact />
        {tools && (
          <nav className="ml-1 flex items-center gap-1 sm:ml-3" aria-label="App">
            <LibraryLink />
            <ToolsMenu />
          </nav>
        )}
        <nav className="ml-auto flex items-center gap-0.5" aria-label="Main">
          {children}
          {signedIn && landing && (
            <Link to="/library" className={NAV_LINK}>
              Library
            </Link>
          )}
          {!signedIn && (
            <Link to="/pricing" className={NAV_LINK}>
              Pricing
            </Link>
          )}
          {!tools && (
            <Link to="/about" className={NAV_LINK}>
              About
            </Link>
          )}
          <AccountLink />
          <ThemeToggle />
        </nav>
      </div>
    </header>
  )
}

/** The Library link, in the primary colour: filled on the library, a light tint elsewhere.
 * (Signed in only, so never in the prerendered pages, which have no current route.) */
function LibraryLink() {
  const current = useRoute().name === 'library'
  return (
    <Link to="/library" aria-current={current ? 'page' : undefined} className={LIBRARY_LINK}>
      Library
    </Link>
  )
}

const LIBRARY_LINK =
  'rounded-full px-3.5 py-1.5 text-sm font-semibold text-primary ring-1 ring-primary/25 hover:bg-primary/10 aria-[current=page]:bg-primary aria-[current=page]:text-on-primary aria-[current=page]:ring-0 aria-[current=page]:hover:bg-primary-hover'

/** The tools, in one dropdown on every screen size. */
function ToolsMenu() {
  const menu = useRef<HTMLDetailsElement>(null)
  // A click outside, or Escape, closes it.
  useEffect(() => {
    const close = (e: Event) => {
      const d = menu.current
      if (!d?.open) return
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !d.contains(e.target as Node))
        d.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  return (
    <details
      ref={menu}
      className="relative"
      data-testid="tools-menu"
      onToggle={(e) => {
        const d = e.currentTarget
        if (d.open) keepInView(d.querySelector<HTMLElement>('[data-menu]'))
      }}
    >
      <summary
        className={`${NAV_LINK} flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden`}
      >
        Tools
        <span aria-hidden="true" className="text-xs">
          ▾
        </span>
      </summary>
      <div
        data-menu
        className="absolute left-0 z-40 mt-1 flex w-64 max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-line bg-surface p-1.5 shadow-float"
      >
        {TOOLS.map((t) => (
          <Link
            key={t.to}
            to={t.to}
            title={t.title}
            className="rounded-lg px-2.5 py-2 text-sm font-medium text-ink hover:bg-hover"
          >
            {t.label}
            {t.note && <span className="font-normal text-ink-soft"> {t.note}</span>}
          </Link>
        ))}
      </div>
    </details>
  )
}

/** "Sign in", or the account (settings, sign out) as a circle with its initials, with the
 * account's email as its tooltip. */
export function AccountLink() {
  const auth = useAuth()
  if (auth.status === 'loading') return null
  if (auth.status === 'signedIn' || auth.status === 'recovery') {
    const { name, email } = auth.account
    return (
      <Link
        to="/account"
        aria-label="Account"
        className="mx-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold tracking-wide text-on-primary ring-offset-2 ring-offset-canvas hover:ring-2 hover:ring-line-strong"
        title={email ? `Signed in as ${email}` : 'Account'}
      >
        <span aria-hidden="true" data-testid="account-initials">
          {initials({ name, email })}
        </span>
      </Link>
    )
  }
  return (
    <Link to="/login" className={NAV_LINK}>
      Sign in
    </Link>
  )
}
