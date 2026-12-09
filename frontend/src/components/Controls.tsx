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
      className="flex touch-pan-y items-center justify-center gap-1 py-2 select-none"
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
      <span className="mx-1 h-6 w-px bg-stone-300" />
      <NavButton label="Flip board (F)" onClick={s.flip}>
        ⇅
      </NavButton>
      {engineButton}
      <button
        onClick={() => {
          usePlay.getState().openSetup(currentFen(s), s.temp ? null : s.currentId)
          s.setMode('play')
        }}
        className="ml-1 rounded-md border border-stone-300 px-2 py-1.5 text-sm hover:bg-stone-200"
        title="Play this position against the computer"
      >
        Play from here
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
      className="flex h-11 w-11 items-center justify-center rounded-md text-2xl text-stone-700 hover:bg-stone-200 disabled:opacity-30 disabled:hover:bg-transparent aria-pressed:bg-green-100 aria-pressed:text-green-800"
    >
      {children}
    </button>
  )
}
