// SPDX-License-Identifier: GPL-3.0-or-later
// The small lock on a button that needs the plan (the coach, Study mode, a new lesson once
// the free ones are used). Put it inside a `relative` button: it sits on the top right corner.

export function LockBadge({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="lock-badge"
      className={`pointer-events-none absolute -top-1.5 -right-1.5 grid h-[18px] w-[18px] place-items-center rounded-full border border-line bg-surface text-ink-soft shadow-sm ${className}`}
    >
      <LockIcon />
    </span>
  )
}

export function LockIcon({ className = 'h-[11px] w-[11px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
    </svg>
  )
}
