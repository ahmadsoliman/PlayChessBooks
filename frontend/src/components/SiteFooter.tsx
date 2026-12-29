// SPDX-License-Identifier: GPL-3.0-or-later
// The site's footer: on the landing page, and at the bottom of the library.
import { Link } from './TopBar'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'

const LINKS: { to: string; label: string }[] = [
  { to: '/games', label: 'Famous games' },
  { to: '/openings', label: 'Openings' },
  { to: '/chess-books', label: 'Chess books' },
  { to: '/free-books', label: 'Free books' },
  { to: '/quiz', label: 'Book quiz' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/about', label: 'About' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms' },
  { to: '/refunds', label: 'Refunds' },
]

export function SiteFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`border-t border-rule ${className}`} data-testid="site-footer">
      <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-6 text-sm text-ink-soft">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="logo-mark h-5 w-7" />
          PlayChessBooks, GPL-3.0
        </span>
        {LINKS.map((l) => (
          <Link key={l.to} to={l.to} className="hover:text-ink">
            {l.label}
          </Link>
        ))}
        <a href={SOURCE} className="hover:text-ink">
          Source code
        </a>
      </div>
    </footer>
  )
}
