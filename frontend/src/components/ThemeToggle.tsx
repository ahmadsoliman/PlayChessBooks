// SPDX-License-Identifier: GPL-3.0-or-later
import { setTheme, useTheme } from '../lib/theme'

/** Sun/moon button. The sun's rays fold away and a bite is taken out of it to make the moon. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useTheme()
  const dark = theme === 'dark'
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setTheme(dark ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 })
      }}
      className={`theme-toggle inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-hover hover:text-ink ${className}`}
      data-dark={dark}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <mask id="theme-toggle-bite">
          <rect width="24" height="24" fill="white" />
          <circle className="bite" cx="24" cy="2" r="7" fill="black" />
        </mask>
        <circle
          className="body"
          cx="12"
          cy="12"
          r="5"
          fill="currentColor"
          mask="url(#theme-toggle-bite)"
        />
        <g className="rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 1.5v2.2M12 20.3v2.2M1.5 12h2.2M20.3 12h2.2M4.6 4.6l1.5 1.5M17.9 17.9l1.5 1.5M4.6 19.4l1.5-1.5M17.9 6.1l1.5-1.5" />
        </g>
      </svg>
    </button>
  )
}
