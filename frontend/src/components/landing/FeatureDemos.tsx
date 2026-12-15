// SPDX-License-Identifier: GPL-3.0-or-later
// Small looping demos beside each feature (PRD §23.2). They play only while on screen.
import type { DrawShape } from '@lichess-org/chessground/draw'
import { Chess } from 'chess.js'
import type { Key } from '@lichess-org/chessground/types'
import { useRef, type ReactNode } from 'react'
import { useFrames, useInView } from '../../hooks/useMotion'
import { parseFen, problems } from '../../lib/boardEdit'
import { gameBySlug } from '../../content/games'
import { MiniBoard } from '../MiniBoard'
import { DemoBoard } from './DemoBoard'
import { MAIN, START_FEN, fenBefore } from './sample'
import './landing.css'

const OPERA = gameBySlug('opera-game')!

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
  tall = false,
}: {
  children: ReactNode
  caption: ReactNode
  frame: number
  testId: string
  /** Room for captions of up to five lines, so the page doesn't jump. */
  tall?: boolean
}) {
  return (
    <div className="mx-auto w-full max-w-[19rem]" data-testid={testId} data-frame={frame}>
      {children}
      <p
        className={`mt-3 text-sm text-ink-soft ${tall ? 'min-h-[7.5em]' : 'min-h-[3em]'}`}
        aria-hidden="true"
      >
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

// A whole book: a PDF page scrolls into view, lessons get borders, one is picked and its
// board comes out into the review (PRD §24.2). Drawn from the sample lesson, not a real book.
const BOOK = [
  { ms: 1400, outlined: 0, picked: false, caption: 'A page of your PDF book.' },
  { ms: 900, outlined: 1, picked: false, caption: 'Each lesson gets a border…' },
  { ms: 1600, outlined: 2, picked: false, caption: '…a diagram with its moves and notes.' },
  { ms: 3400, outlined: 2, picked: true, caption: 'Pick one: check the board, then study it.' },
]

function PageLines({ n, short }: { n: number; short?: boolean }) {
  return (
    <span className="mt-1.5 flex flex-col gap-1" aria-hidden="true">
      {Array.from({ length: n }, (_, k) => (
        <span
          key={k}
          className={`block h-1 rounded-full bg-stone-300 ${k === 1 ? 'w-1/2 bg-stone-500' : k === n - 1 && short ? 'w-2/3' : 'w-full'}`}
        />
      ))}
    </span>
  )
}

export function BookDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    BOOK.map((f) => f.ms),
    useInView(box),
    BOOK.length - 1,
  )
  const f = BOOK[i]
  const lessons = [START_FEN, fenBefore(6)]
  return (
    <div ref={box}>
      <Demo testId="book-demo" frame={i} caption={f.caption}>
        <div
          className="relative aspect-[1/1.3] rounded-md bg-white p-4 shadow-lift"
          aria-hidden="true"
        >
          {lessons.map((fen, k) => (
            <div
              key={k}
              className={`book-demo-lesson relative mb-3 rounded-md p-1.5 ${k < f.outlined ? 'is-outlined' : ''} ${
                f.picked && k === 0 ? 'is-picked' : ''
              }`}
            >
              <div className="mx-auto w-[46%]">
                <MiniBoard fen={fen} />
              </div>
              <PageLines n={4} short />
            </div>
          ))}
          {f.picked && (
            <span className="book-demo-menu absolute top-[38%] left-[12%] rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink shadow-lift">
              Turn into a lesson
            </span>
          )}
        </div>
      </Demo>
    </div>
  )
}

// Famous game: the last moves of Morphy's Opera Game, with our notes as captions.
const OPERA_FRAMES = (() => {
  const chess = new Chess()
  const moves = OPERA.moves.split(' ')
  const frames: { ms: number; fen: string; last?: string; caption: string }[] = []
  moves.forEach((san, k) => {
    const m = chess.move(san)
    const ply = k + 1
    if (ply < 25) return
    const no = `${Math.ceil(ply / 2)}.${ply % 2 ? '' : '..'}`
    frames.push({
      ms: OPERA.notes[ply] ? 3000 : 1300,
      fen: chess.fen(),
      last: m.from + m.to,
      caption: `${no} ${san}${OPERA.notes[ply] ? ` ${OPERA.notes[ply]}` : ''}`,
    })
  })
  return frames
})()

export function FamousGameDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    OPERA_FRAMES.map((f) => f.ms),
    useInView(box),
    OPERA_FRAMES.length - 1,
  )
  const f = OPERA_FRAMES[i]
  return (
    <div ref={box}>
      <Demo frame={i} testId="game-demo" caption={f.caption} tall>
        <DemoBoard fen={f.fen} lastMove={f.last} />
      </Demo>
    </div>
  )
}

// Coach: a question about the Opera Game before 16.Qb8+, and the kind of answer it gives.
const COACH_FEN = (() => {
  const chess = new Chess()
  for (const san of OPERA.moves.split(' ').slice(0, 30)) chess.move(san)
  return chess.fen()
})()
const COACH = [
  { ms: 1800, shapes: [], q: false, a: false },
  { ms: 1600, shapes: [], q: true, a: false },
  { ms: 4200, shapes: [arrow('b3b8', 'good'), arrow('d1d8', 'good')], q: true, a: true },
]

export function CoachDemo() {
  const box = useRef<HTMLDivElement>(null)
  const i = useFrames(
    COACH.map((f) => f.ms),
    useInView(box),
    COACH.length - 1,
  )
  const f = COACH[i]
  return (
    <div ref={box}>
      <Demo
        frame={i}
        testId="coach-demo"
        caption={f.a ? 'Every move the coach names is checked first.' : 'White to move.'}
      >
        <DemoBoard fen={COACH_FEN} lastMove="f6d7" shapes={f.shapes} />
        <div className="mt-3 space-y-2 text-sm" aria-hidden="true">
          <p
            className="hidden-text ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-sunken px-3 py-2 text-ink"
            data-hidden={!f.q}
          >
            Why can White give up the queen here?
          </p>
          <p
            className="hidden-text rounded-2xl rounded-bl-sm border border-line bg-surface px-3 py-2 text-ink"
            data-hidden={!f.a}
          >
            <span className="font-semibold">✦ Coach</span> After 16.Qb8+ Black must take with the
            knight, which leaves d8. Then 17.Rd8# is mate: the bishop on g5 guards the rook.
          </p>
        </div>
      </Demo>
    </div>
  )
}
