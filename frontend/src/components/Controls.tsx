// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef } from 'react'
import { shownChildren } from '../lib/sideLines'
import { node } from '../lib/tree'
import { turnOf } from '../lib/position'
import { awaitingGuess, currentFen, useLesson } from '../store/lessonStore'
import { useEngine } from '../store/engineStore'
import { usePlay } from '../store/playStore'
import { isUserNode } from '../lib/exploreTree'
import { startFix } from '../store/fixes'

/**
 * Navigation under the board. Swipe left/right on this bar to step on touch screens.
 * fen is the position on the board; over hides the turn when the game has ended.
 */
export function Controls({ fen, over }: { fen: string; over: boolean }) {
  // Phones: one row (turn disc, moves, restart) to leave room for the text below.
  // Wide screens: the turn and "Restart lesson" on a row above the moves.
  return (
    <div className="flex items-center gap-1 pt-1 pb-1 lg:flex-wrap lg:justify-between lg:gap-x-2 lg:gap-y-1 lg:pt-1.5 lg:pb-0">
      <BoardStatus fen={fen} over={over} />
    </div>
  )
}

/** Whose move it is, "Restart lesson", and the move buttons. */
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
  // A book move on the board can be fixed when it was misread.
  const cur = s.tree ? node(s.tree, s.currentId) : null
  const canFix =
    s.mode !== 'play' && !s.temp && !s.edit && !!cur && cur !== s.tree?.root && !isUserNode(cur)
  return (
    <>
      {over ? (
        <span className="w-2 lg:w-auto" />
      ) : (
        <span
          data-testid="turn"
          title={`${name} to move${who ? ` · ${who}` : ''}`}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full p-1.5 text-sm font-medium lg:px-2.5 lg:py-0.5 ${
            waiting ? 'bg-marker text-on-marker' : 'text-ink-soft'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-3.5 w-3.5 rounded-full border border-ink-faint ${
              side === 'white' ? 'bg-white' : 'bg-neutral-900'
            }`}
          />
          <span className="sr-only lg:not-sr-only">
            {name} to move
            {who && <span className="font-normal opacity-80">{` · ${who}`}</span>}
          </span>
        </span>
      )}
      {canFix && (
        <button
          onClick={() => startFix({ kind: 'replace', nodeId: cur.id })}
          aria-label="Fix move"
          className="order-last inline-flex h-10 w-7 shrink-0 min-[360px]:w-8 items-center justify-center gap-1 rounded-full text-lg font-medium text-ink-soft hover:bg-hover hover:text-ink lg:order-none lg:ml-auto lg:h-auto lg:w-auto lg:px-2.5 lg:py-0.5 lg:text-sm"
          title="Misread? Replace the move on the board with the right one"
        >
          <span aria-hidden="true">✎</span>
          <span className="hidden lg:inline">Fix move</span>
        </button>
      )}
      {canRestart && (
        <button
          onClick={s.restart}
          aria-label="Restart lesson"
          className="order-last inline-flex h-10 w-7 shrink-0 min-[360px]:w-8 items-center justify-center gap-1 rounded-full text-lg font-medium text-ink-soft hover:bg-hover hover:text-ink lg:order-none lg:h-auto lg:w-auto lg:px-2.5 lg:py-0.5 lg:text-sm"
          title="Back to the first move, with the author's text hidden again"
        >
          <span aria-hidden="true">↺</span>
          <span className="hidden lg:inline">Restart lesson</span>
        </button>
      )}
      <div className="min-w-0 flex-1 lg:basis-full">
        <NavBar />
      </div>
    </>
  )
}

function NavBar() {
  const mode = useLesson((s) => s.mode)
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
  return mode === 'play' ? (
    <PlayNav engineButton={engineButton} />
  ) : (
    <BookNav engineButton={engineButton} />
  )
}

/** Play: step back through the game (read only), flip and engine. */
function PlayNav({ engineButton }: { engineButton: React.ReactNode }) {
  const flip = useLesson((s) => s.flip)
  const game = usePlay((p) => p.game)
  const viewPly = usePlay((p) => p.viewPly)
  const { viewAt, viewStep } = usePlay.getState()
  const plies = game?.moves.length ?? 0
  const at = viewPly ?? plies
  return (
    <div className="flex items-center justify-center gap-0 sm:gap-1">
      {game && (
        <>
          <NavButton label="Start (Home)" onClick={() => viewAt(0)} disabled={at === 0}>
            ⇤
          </NavButton>
          <NavButton label="Previous move (←)" onClick={() => viewStep(-1)} disabled={at === 0}>
            ‹
          </NavButton>
          <NavButton label="Next move (→)" onClick={() => viewStep(1)} disabled={at === plies}>
            ›
          </NavButton>
          <NavButton
            label="Back to the game (End)"
            onClick={() => viewAt(null)}
            disabled={at === plies}
          >
            ⇥
          </NavButton>
          <span className="mx-0.5 h-6 w-px bg-line sm:mx-1" />
        </>
      )}
      <NavButton label="Flip board (F)" onClick={flip}>
        ⇅
      </NavButton>
      {engineButton}
    </div>
  )
}

function BookNav({ engineButton }: { engineButton: React.ReactNode }) {
  const s = useLesson()
  const tree = s.tree!
  const cur = node(tree, s.currentId)
  const atStart = cur === tree.root && !s.temp
  // Guess the move: the next move is the user's to find, so it can't be stepped to.
  const atEnd = !cur.children.length || !!s.temp || awaitingGuess(s)
  const swipeX = useRef<number | null>(null)
  return (
    <div
      data-tour="moves"
      className="flex touch-pan-y items-center justify-center gap-0 select-none sm:gap-1"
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
        disabled={shownChildren(s, cur).length < 2 || !!s.temp}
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
        className="ml-1 hidden shrink-0 rounded-full border border-line-strong px-3.5 py-2 lg:inline-block text-sm font-semibold whitespace-nowrap text-ink hover:bg-hover"
        title="Play this position against the computer"
        aria-label="Play from here"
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
      className="flex h-10 w-7 shrink-0 items-center justify-center rounded-full text-2xl min-[360px]:w-8 text-ink-soft hover:bg-hover hover:text-ink disabled:opacity-25 disabled:hover:bg-transparent aria-pressed:bg-marker aria-pressed:text-on-marker sm:h-11 sm:w-11 lg:h-10 lg:w-10"
    >
      {children}
    </button>
  )
}
