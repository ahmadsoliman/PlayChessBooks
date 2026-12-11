// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react'
import { signOut, useAuth } from '../lib/auth'
import { navigate } from '../lib/router'
import { ThemeToggle } from './ThemeToggle'

export function Link({
  to,
  children,
  className,
  'aria-label': label,
}: {
  to: string
  children: ReactNode
  className?: string
  'aria-label'?: string
}) {
  return (
    <a
      href={to}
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

/** Header of the library, import, set up and about screens. */
export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-x-1 px-3 py-2 sm:px-5">
        <Logo compact />
        <nav className="ml-auto flex items-center gap-0.5">
          {children}
          <Link to="/library" className={NAV_LINK}>
            Library
          </Link>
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

/** "Sign in", or "Sign out" with the account's email as its tooltip. */
export function AccountLink() {
  const auth = useAuth()
  if (auth.status === 'loading') return null
  if (auth.status === 'signedIn' || auth.status === 'recovery') {
    return (
      <button
        type="button"
        className={NAV_LINK}
        title={auth.account.email ? `Signed in as ${auth.account.email}` : undefined}
        onClick={() => {
          void signOut().then(() => navigate('/'))
        }}
      >
        Sign out
      </button>
    )
  }
  return (
    <Link to="/login" className={NAV_LINK}>
      Sign in
    </Link>
  )
}
