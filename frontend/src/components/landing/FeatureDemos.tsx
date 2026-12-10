// SPDX-License-Identifier: GPL-3.0-or-later
// Small looping demos beside each feature (PRD §23.2). They play only while on screen.
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useRef, type ReactNode } from 'react'
import { useFrames, useInView } from '../../hooks/useMotion'
import { parseFen, problems } from '../../lib/boardEdit'
import { DemoBoard } from './DemoBoard'
import { MAIN, START_FEN, fenBefore } from './sample'
import './landing.css'

const arrow = (uci: string, brush: string): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
})

function Demo({
  children,
  caption,
  frame,
  testId,
}: {
  children: ReactNode
  caption: ReactNode
  frame: number
  testId: string
}) {
  return (
    <div className="mx-auto w-full max-w-[19rem]" data-testid={testId} data-frame={frame}>
      {children}
      <p className="mt-3 min-h-[3em] text-sm text-ink-soft" aria-hidden="true">
        {caption}
      </p>
    </div>
  )
}

// Study: guess the book move, then the author's note appears (ply 7, 4...♔g7!).
const GUESS = MAIN[6]
const STUDY = [
  { ms: 2200, fen: fenBefore(6), shapes: [], caption: 'Black to move. What did the book play?' },
  {
    ms: 1800,
    fen: fenBefore(6),
    shapes: [arrow('f3e4', 'bad')],
    caption: '…♗e4 is not the book move. Try again.',
  },
  {
    ms: 1300,
    fen: fenBefore(6),
    shapes: [arrow(GUESS.uci, 'good')],
    caption: `…${GUESS.text} is the book move.`,
  },
  { ms: 3200, fen: GUESS.fenAfter, last: GUESS.uci, shapes: [], caption: 'Now the note appears.' },
]

export function StudyDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    STUDY.map((f) => f.ms),
    useInView(box),
    STUDY.length - 1,
  )
  const f = STUDY[i]
  const shown = i === STUDY.length - 1
  return (
    <div ref={box}>
      <Demo frame={i} testId="study-demo" caption={f.caption}>
        <DemoBoard fen={f.fen} lastMove={f.last} shapes={f.shapes} orientation="black" />
        <p
          className="hidden-text mt-3 border-l-2 border-marker pl-3 font-book text-ink"
          data-hidden={!shown}
          aria-hidden="true"
        >
          <b>4…{GUESS.text}</b> {GUESS.comment}
        </p>
      </Demo>
    </div>
  )
}

// Play: the visitor has Black and plays 5...♗d1?; the bar swings and Stockfish punishes it.
const PLAY = [
  { ms: 2000, ply: 8, white: 0.55, shapes: [], caption: 'You have Black. Your move.' },
  { ms: 2200, ply: 9, white: 0.9, shapes: [], caption: 'You play ♗d1. The bar swings to White.' },
  {
    ms: 2200,
    ply: 9,
    white: 0.9,
    shapes: [arrow(MAIN[9].uci, 'engine1')],
    caption: 'Engine arrows show its best move.',
  },
  { ms: 2800, ply: 10, white: 0.93, shapes: [], caption: 'Stockfish plays g5. White is winning.' },
]

export function PlayDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    PLAY.map((f) => f.ms),
    useInView(box),
    PLAY.length - 1,
  )
  const f = PLAY[i]
  const move = MAIN[f.ply - 1]
  return (
    <div ref={box}>
      <Demo frame={i} testId="play-demo" caption={f.caption}>
        <div className="flex gap-1.5">
          <div
            className="flex w-3 shrink-0 flex-col overflow-hidden rounded-full bg-[#1b2236]"
            aria-hidden="true"
          >
            <div
              className="shrink-0 bg-[#f1f3f8] transition-[flex-basis] duration-700"
              style={{ flexBasis: `${f.white * 100}%` }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <DemoBoard
              fen={move.fenAfter}
              lastMove={move.uci}
              shapes={f.shapes}
              orientation="black"
            />
          </div>
        </div>
      </Demo>
    </div>
  )
}

// Set up a position: pieces go on an empty board one by one until it is legal.
const PIECES: [string, string][] = [
  ['h5', 'K'],
  ['d7', 'k'],
  ['g3', 'P'],
  ['h4', 'P'],
  ['f5', 'P'],
  ['d5', 'b'],
]
function placement(n: number): string {
  const board = new Map(PIECES.slice(0, n))
  const rows: string[] = []
  for (let r = 8; r >= 1; r--) {
    let row = ''
    let gap = 0
    for (const f of 'abcdefgh') {
      const p = board.get(f + r)
      if (!p) gap++
      else {
        row += (gap || '') + p
        gap = 0
      }
    }
    rows.push(row + (gap || ''))
  }
  return rows.join('/')
}
const EDITOR = PIECES.map((_, k) => {
  const fen = `${placement(k + 1)} b - - 0 1`
  const issue = problems(parseFen(fen)!)[0]
  return {
    ms: k === PIECES.length - 1 ? 3200 : 1000,
    fen,
    caption: issue ?? 'Both kings are on. Keep adding pieces.',
  }
})
EDITOR.unshift({
  ms: 1200,
  fen: '8/8/8/8/8/8/8/8 b - - 0 1',
  caption: 'Start from an empty board.',
})
EDITOR[EDITOR.length - 1].caption = 'Legal, Black to move. Open it in Explore or play it.'
if (EDITOR[EDITOR.length - 1].fen !== START_FEN)
  throw new Error('editor demo must end on the sample')

export function EditorDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    EDITOR.map((f) => f.ms),
    useInView(box),
    EDITOR.length - 1,
  )
  const f = EDITOR[i]
  return (
    <div ref={box}>
      <Demo frame={i} testId="editor-demo" caption={f.caption}>
        <DemoBoard fen={f.fen} />
      </Demo>
    </div>
  )
}
