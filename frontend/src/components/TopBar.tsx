// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react'
import { useAuth } from '../lib/auth'
import { keepInView } from '../lib/keepInView'
import { navigate } from '../lib/router'
import { ThemeToggle } from './ThemeToggle'

export function Link({
  to,
  children,
  className,
  title,
  'aria-label': label,
}: {
  to: string
  children: ReactNode
  className?: string
  title?: string
  'aria-label'?: string
}) {
  return (
    <a
      href={to}
      title={title}
      aria-label={label}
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

/** The knight mark and name, used in every header. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      aria-label="PlayChessBooks home"
      className="group inline-flex items-center gap-2 rounded-md font-book text-lg font-semibold tracking-tight text-ink"
    >
      <span
        aria-hidden="true"
        className="logo-knight h-8 w-8 rounded-lg bg-primary transition-transform duration-300 ease-[var(--ease-snap)] group-hover:-rotate-12"
      />
      <span className={compact ? 'hidden sm:inline' : ''}>PlayChessBooks</span>
    </Link>
  )
}

export const NAV_LINK =
  'rounded-full px-3 py-2 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink'

/** The app's tools, in the header of every signed-in screen (PRD §25.1). */
const TOOLS: { to: string; label: string; title?: string }[] = [
  { to: '/analysis', label: 'Analysis', title: 'Analyse from the starting position' },
  { to: '/play', label: 'Play', title: 'Play a full game against the computer' },
  { to: '/board', label: 'Set up a position', title: 'Set up a position or upload a board image' },
  { to: '/library', label: 'Library' },
]

/**
 * Header of the library, import, set up and about screens. Signed in, it links the app's
 * tools; signed-out screens show none of them. The landing page (`landing`) links only the
 * Library, and only when signed in.
 */
export function TopBar({ children, landing = false }: { children?: ReactNode; landing?: boolean }) {
  const signedIn = useAuth().status === 'signedIn'
  const tools = signedIn && !landing
  return (
    <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-x-1 px-3 py-2 sm:px-5">
        <Logo compact />
        <nav className="ml-auto flex items-center gap-0.5" aria-label="Main">
          {children}
          {signedIn && landing && (
            <Link to="/library" className={NAV_LINK}>
              Library
            </Link>
          )}
          {tools && (
            <>
              <div className="hidden items-center gap-0.5 md:flex" data-testid="nav-tools">
                {TOOLS.map((t) => (
                  <Link key={t.to} to={t.to} className={NAV_LINK} title={t.title}>
                    {t.label}
                  </Link>
                ))}
              </div>
              <ToolsMenu />
            </>
          )}
          {!signedIn && (
            <Link to="/pricing" className={NAV_LINK}>
              Pricing
            </Link>
          )}
          <Link to="/about" className={NAV_LINK}>
            About
          </Link>
          <AccountLink />
          <ThemeToggle />
        </nav>
      </div>
    </header>
  )
}

/** On phones the tool links fold into one Menu button. */
function ToolsMenu() {
  return (
    <details
      className="relative md:hidden"
      onToggle={(e) => {
        const d = e.currentTarget
        if (d.open) keepInView(d.querySelector<HTMLElement>('[data-menu]'))
      }}
    >
      <summary className={`${NAV_LINK} cursor-pointer list-none`}>Menu</summary>
      <div
        data-menu
        className="absolute right-0 z-40 mt-1 flex w-56 max-w-[calc(100vw-1rem)] flex-col rounded-xl border border-line bg-surface p-1.5 shadow-float"
      >
        {TOOLS.map((t) => (
          <Link
            key={t.to}
            to={t.to}
            className="rounded-lg px-2.5 py-2 text-sm font-medium text-ink hover:bg-hover"
          >
            {t.label}
          </Link>
        ))}
      </div>
    </details>
  )
}

/** "Sign in", or "Account" (settings, sign out) with the account's email as its tooltip. */
export function AccountLink() {
  const auth = useAuth()
  if (auth.status === 'loading') return null
  if (auth.status === 'signedIn' || auth.status === 'recovery') {
    return (
      <Link
        to="/account"
        className={NAV_LINK}
        title={auth.account.email ? `Signed in as ${auth.account.email}` : undefined}
      >
        Account
      </Link>
    )
  }
  return (
    <Link to="/login" className={NAV_LINK}>
      Sign in
    </Link>
  )
}
