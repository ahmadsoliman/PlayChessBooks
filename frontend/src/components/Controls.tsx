// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef } from 'react'
import { node } from '../lib/tree'
import { turnOf } from '../lib/position'
import { awaitingGuess, currentFen, useLesson } from '../store/lessonStore'
import { useEngine } from '../store/engineStore'
import { usePlay } from '../store/playStore'

/**
 * Navigation under the board. Swipe left/right on this bar to step on touch screens.
 * fen is the position on the board; over hides the turn when the game has ended.
 */
export function Controls({ fen, over }: { fen: string; over: boolean }) {
  return (
    <>
      <BoardStatus fen={fen} over={over} />
      <NavBar />
    </>
  )
}

/** Whose move it is, and "Restart lesson". */
function BoardStatus({ fen, over }: { fen: string; over: boolean }) {
  const s = useLesson()
  const waiting = awaitingGuess(s)
  const game = usePlay((p) => p.game)
  const side = turnOf(fen)
  const name = side === 'white' ? 'White' : 'Black'
  const who =
    s.mode === 'play' && game
      ? side === game.userColor
        ? 'you'
        : 'computer'
      : waiting
        ? 'your guess'
        : null
  const canRestart = s.mode !== 'play' && !!s.tree?.root.children.length
  return (
    <div className="flex min-h-8 items-center justify-between gap-2 pt-2 text-sm">
      {over ? (
        <span />
      ) : (
        <span
          data-testid="turn"
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
            waiting ? 'bg-marker text-on-marker' : 'text-ink-soft'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-3.5 w-3.5 rounded-full border border-ink-faint ${
              side === 'white' ? 'bg-white' : 'bg-neutral-900'
            }`}
          />
          {name} to move
          {who && <span className="font-normal opacity-80">{`· ${who}`}</span>}
        </span>
      )}
      {canRestart && (
        <button
          onClick={s.restart}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium text-ink-soft hover:bg-hover hover:text-ink"
          title="Back to the first move, with the author's text hidden again"
        >
          <span aria-hidden="true">↺</span> Restart lesson
        </button>
      )}
    </div>
  )
}

function NavBar() {
  const s = useLesson()
  const tree = s.tree!
  const cur = node(tree, s.currentId)
  const atStart = cur === tree.root && !s.temp
  // Guess the move: the next move is the user's to find, so it can't be stepped to.
  const atEnd = !cur.children.length || !!s.temp || awaitingGuess(s)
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
      <div className="flex items-center justify-center gap-1 pb-2">
        <NavButton label="Flip board (F)" onClick={s.flip}>
          ⇅
        </NavButton>
        {engineButton}
      </div>
    )
  }

  return (
    <div
      className="flex touch-pan-y items-center justify-center gap-0 pb-2 select-none sm:gap-1"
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
