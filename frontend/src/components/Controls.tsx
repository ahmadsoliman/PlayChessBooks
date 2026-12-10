// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef } from 'react'
import { node } from '../lib/tree'
import { currentFen, useLesson } from '../store/lessonStore'
import { useEngine } from '../store/engineStore'
import { usePlay } from '../store/playStore'

/** Navigation under the board. Swipe left/right on this bar to step on touch screens. */
export function Controls() {
  const s = useLesson()
  const tree = s.tree!
  const cur = node(tree, s.currentId)
  const atStart = cur === tree.root && !s.temp
  const atEnd = !cur.children.length || !!s.temp
  const swipeX = useRef<number | null>(null)
  const engineOn = useEngine((e) => e.enabled)
  const toggleEngine = useEngine((e) => e.toggle)
  const engineButton = (
    <NavButton
      label={engineOn ? 'Engine off (E)' : 'Engine on (E)'}
      onClick={toggleEngine}
      pressed={engineOn}
    >
      ⚙︎
    </NavButton>
  )
  if (s.mode === 'play') {
    return (
      <div className="flex items-center justify-center gap-1 py-2">
        <NavButton label="Flip board (F)" onClick={s.flip}>
          ⇅
        </NavButton>
        {engineButton}
      </div>
    )
  }

  return (
    <div
      className="flex touch-pan-y items-center justify-center gap-0 py-2 select-none sm:gap-1"
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse') swipeX.current = e.clientX
      }}
      onPointerUp={(e) => {
        if (swipeX.current === null) return
        const dx = e.clientX - swipeX.current
        swipeX.current = null
        if (dx > 40) s.prev()
        else if (dx < -40) s.next()
      }}
    >
      <NavButton label="Start (Home)" onClick={s.home} disabled={atStart}>
        ⇤
      </NavButton>
      <NavButton label="Previous move (←)" onClick={s.prev} disabled={atStart}>
        ‹
      </NavButton>
      <NavButton
        label="Back to split (↑)"
        onClick={s.backToSplit}
        disabled={!s.temp && !hasSplit(s)}
      >
        ↰
      </NavButton>
      <NavButton
        label="Enter variation (↓)"
        onClick={s.enterVariation}
        disabled={cur.children.length < 2 || !!s.temp}
      >
        ↳
      </NavButton>
      <NavButton label="Next move (→)" onClick={s.next} disabled={atEnd}>
        ›
      </NavButton>
      <NavButton label="End of line (End)" onClick={s.end} disabled={atEnd}>
        ⇥
      </NavButton>
      <span className="mx-0.5 h-6 w-px bg-line sm:mx-1" />
      <NavButton label="Flip board (F)" onClick={s.flip}>
        ⇅
      </NavButton>
      {engineButton}
      <button
        onClick={() => {
          usePlay.getState().openSetup(currentFen(s), s.temp ? null : s.currentId)
          s.setMode('play')
        }}
        className="ml-1 shrink-0 rounded-full border border-line-strong px-3.5 py-2 text-sm font-semibold whitespace-nowrap text-ink hover:bg-hover"
        title="Play this position against the computer"
        aria-label="Play from here"
      >
        <span className="sm:hidden">Play</span>
        <span className="hidden sm:inline">Play from here</span>
      </button>
    </div>
  )
}

function hasSplit(s: ReturnType<typeof useLesson.getState>): boolean {
  const t = s.tree!
  for (let id = s.currentId; ;) {
    const p = t.parent.get(id)
    if (!p) return false
    if (p.children[0].id !== id) return true
    id = p.id
  }
}

function NavButton({
  children,
  label,
  onClick,
  disabled,
  pressed,
}: {
  children: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
}) {
  return (
    <button
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-11 w-9 items-center justify-center rounded-full text-2xl text-ink-soft hover:bg-hover hover:text-ink disabled:opacity-25 disabled:hover:bg-transparent aria-pressed:bg-marker aria-pressed:text-on-marker sm:w-11"
    >
      {children}
    </button>
  )
}
