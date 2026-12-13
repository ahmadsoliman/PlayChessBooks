// SPDX-License-Identifier: GPL-3.0-or-later
// Page bookmarks in the book viewer: one tap marks the page being read; the list jumps back.
// They're kept with the book in the user's library (lib/books.ts).
import { useEffect, useRef } from 'react'
import { keepInView } from '../../lib/keepInView'

const ICON_BUTTON =
  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-hover hover:text-ink'

function Ribbon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M6.5 3.5h11v17l-5.5-4-5.5 4z"
        fill={filled ? 'var(--marker)' : 'none'}
        stroke={filled ? 'var(--on-marker)' : 'currentColor'}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Bookmark the page being read, or take its bookmark away. */
export function BookmarkToggle({
  page,
  on,
  onToggle,
}: {
  page: number
  on: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`Bookmark page ${page}`}
      title={on ? `Remove the bookmark on page ${page}` : `Bookmark page ${page}`}
      onClick={onToggle}
      className={`${ICON_BUTTON} ${on ? '!text-ink' : ''}`}
    >
      <Ribbon filled={on} />
    </button>
  )
}

const lessonsLabel = (lessons: number | null) =>
  lessons ? `${lessons} lesson${lessons === 1 ? '' : 's'}` : null

export function BookmarkList({
  pages,
  current,
  lessonCount,
  onJump,
  onRemove,
}: {
  pages: number[]
  current: number
  lessonCount: (page: number) => number | null
  onJump: (page: number) => void
  onRemove?: (page: number) => void
}) {
  return (
    <ul className="space-y-0.5 text-sm">
      {pages.map((p) => {
        const extra = lessonsLabel(lessonCount(p))
        return (
          <li key={p} className="flex items-center gap-1">
            <button
              onClick={() => onJump(p)}
              aria-current={p === current ? 'page' : undefined}
              className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover ${
                p === current ? 'bg-hover font-semibold' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className="h-3.5 w-2.5 shrink-0 bg-marker [clip-path:polygon(0_0,100%_0,100%_100%,50%_72%,0_100%)]"
              />
              <span className="flex-1">Page {p}</span>
              {extra && <span className="text-xs text-ink-faint">{extra}</span>}
            </button>
            {onRemove && (
              <button
                onClick={() => onRemove(p)}
                aria-label={`Remove the bookmark on page ${p}`}
                className="h-8 w-8 shrink-0 rounded-full text-ink-faint hover:bg-hover hover:text-ink"
              >
                ×
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The list of bookmarks, from the header: on phones it's the only way to see them. */
export function BookmarksMenu({
  open,
  onOpen,
  pages,
  ...list
}: {
  open: boolean
  onOpen: (open: boolean) => void
  pages: number[]
  current: number
  lessonCount: (page: number) => number | null
  onJump: (page: number) => void
  onRemove: (page: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Escape or a click elsewhere closes it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false)
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open, onOpen])

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => onOpen(!open)}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
      >
        <span className="hidden sm:inline">Bookmarks</span>
        <span className="sm:hidden">Marks</span>
        {pages.length > 0 && (
          <span className="rounded-full bg-marker px-1.5 text-xs font-semibold text-on-marker tabular-nums">
            {pages.length}
          </span>
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          role="dialog"
          ref={keepInView}
          aria-label="Bookmarks"
          className="absolute right-0 z-40 mt-1 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-line bg-surface p-1.5 text-ink shadow-lift"
        >
          {pages.length === 0 ? (
            <p className="px-2 py-2 text-sm text-ink-soft">
              No bookmarks yet. Tap the ribbon next to the page number to bookmark the page you're
              reading.
            </p>
          ) : (
            <div className="max-h-[60dvh] overflow-y-auto">
              <BookmarkList pages={pages} {...list} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
