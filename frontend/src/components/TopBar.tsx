// SPDX-License-Identifier: GPL-3.0-or-later
import type { ReactNode } from 'react'
import { navigate } from '../lib/router'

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

/** Header of the library, import and about screens. */
export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-300 bg-white px-4 py-2">
      <Link to="/" className="text-lg font-bold tracking-tight">
        ♞ PlayChessBooks
      </Link>
      <nav className="ml-auto flex items-center gap-1 text-sm">
        {children}
        <Link to="/library" className="rounded-md px-3 py-2 hover:bg-stone-200">
          Library
        </Link>
        <Link to="/about" className="rounded-md px-3 py-2 hover:bg-stone-200">
          About
        </Link>
      </nav>
    </header>
  )
}
