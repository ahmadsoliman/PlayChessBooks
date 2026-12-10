// SPDX-License-Identifier: GPL-3.0-or-later
// The hero animation (PRD §23.2): a printed diagram is read, comes alive, and its moves play
// while they are marked in the book text.
import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { useFrames, useInView, useReducedMotion } from '../../hooks/useMotion'
import { annotationShapes } from '../../lib/brushes'
import { DemoBoard } from './DemoBoard'
import { GAME, MAIN, START_FEN } from './sample'
import './landing.css'

const PLIES = 10
const LINE = MAIN.slice(0, PLIES)

type Frame = { phase: 'print' | 'scan' | 'alive'; ply: number; ms: number }
const FRAMES: Frame[] = [
  { phase: 'print', ply: 0, ms: 1800 },
  { phase: 'scan', ply: 0, ms: 1400 },
  { phase: 'alive', ply: 0, ms: 1000 },
  ...LINE.map((p, i) => ({
    phase: 'alive' as const,
    ply: i + 1,
    ms: i === PLIES - 1 ? 3200 : p.comment ? 2400 : 1100,
  })),
]
const DURATIONS = FRAMES.map((f) => f.ms)
const LAST = FRAMES.length - 1

/** A book diagram: white light squares, hatched dark squares, a heavy frame. */
const PRINT_BOARD = (() => {
  let squares = ''
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++)
      if ((r + f) % 2 === 1)
        squares += `<rect x='${f * 10}' y='${r * 10}' width='10' height='10' fill='url(%23h)'/>`
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'>` +
    `<defs><pattern id='h' width='1.6' height='1.6' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>` +
    `<rect width='1.6' height='1.6' fill='white'/><rect width='0.7' height='1.6' fill='%23333'/></pattern></defs>` +
    `<rect width='80' height='80' fill='white'/>${squares}` +
    `<rect x='0.4' y='0.4' width='79.2' height='79.2' fill='none' stroke='%23222' stroke-width='0.8'/></svg>`
  return `url("data:image/svg+xml,${svg}")`
})()

export function HeroDemo() {
  const box = useRef<HTMLDivElement>(null)
  const visible = useInView(box)
  const reduced = useReducedMotion()
  const [paused, setPaused] = useState(false)
  const i = useFrames(DURATIONS, visible && !paused, LAST)
  const frame = FRAMES[i]
  const ply = frame.ply
  const move = ply > 0 ? LINE[ply - 1] : undefined
  const shapes = useMemo(() => (move ? annotationShapes(move.annotations) : []), [move])

  return (
    <figure className="m-0" data-testid="hero-demo" data-frame={i}>
      <div
        ref={box}
        // No tilt or other transform here: chessground measures the board with
        // getBoundingClientRect, so a rotated parent would shift every piece off its square.
        className="rounded-xl bg-surface p-5 shadow-lift sm:p-7"
      >
        <div
          className="book-diagram relative mx-auto w-full max-w-[22rem]"
          data-print={frame.phase !== 'alive'}
          data-phase={frame.phase}
          style={{ '--print-board': PRINT_BOARD } as CSSProperties}
        >
          <DemoBoard fen={move?.fenAfter ?? START_FEN} lastMove={move?.uci} shapes={shapes} />
          <div className="scan-line" />
        </div>
        <p className="mt-3 text-center font-book text-sm text-ink-soft italic">{GAME}</p>
        <p
          className="mt-4 font-book text-[1.05rem] leading-relaxed text-ink"
          aria-label="Book text"
        >
          {LINE.map((p, k) => (
            <span key={k}>
              {p.number && <>{p.number}</>}
              <b className="marked font-semibold" data-on={k < ply} data-current={k === ply - 1}>
                {p.text}
              </b>{' '}
              {p.comment && <>{p.comment} </>}
            </span>
          ))}
        </p>
      </div>
      {!reduced && (
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="mt-3 rounded-md px-3 py-1.5 text-sm text-ink-soft hover:bg-hover focus-visible:outline-2 focus-visible:outline-ink"
        >
          {paused ? '▶ Play animation' : '❚❚ Pause animation'}
        </button>
      )}
    </figure>
  )
}
