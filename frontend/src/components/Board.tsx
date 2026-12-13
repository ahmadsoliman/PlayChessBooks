// SPDX-License-Identifier: GPL-3.0-or-later
// Thin React wrapper around chessground (the Lichess board).
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '../styles/board.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import { useEffect, useRef, useState } from 'react'
import { BRUSHES } from '../lib/brushes'
import { inCheck, isPromotion, legalDests, turnOf, type Color } from '../lib/position'

export interface BoardProps {
  fen: string
  orientation: Color
  lastMove?: string // UCI
  /** Which side may move; null for a view-only board. */
  movableColor: Color | 'both' | null
  shapes?: DrawShape[]
  onMove?: (uci: string) => void
  /** Change it to put the pieces back on `fen` after a move that was not taken. */
  resetKey?: number
}

const PROMOTIONS = [
  ['q', '♛', 'Queen'],
  ['r', '♜', 'Rook'],
  ['b', '♝', 'Bishop'],
  ['n', '♞', 'Knight'],
] as const

export function Board({
  fen,
  orientation,
  lastMove,
  movableColor,
  shapes,
  onMove,
  resetKey,
}: BoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null)

  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])

  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      animation: { enabled: true, duration: 200 },
      highlight: { lastMove: true, check: true },
      drawable: { enabled: true },
      movable: { free: false, showDests: true },
      premovable: { enabled: false },
    })
    // Add our brushes next to chessground's defaults (which user-drawn arrows rely on).
    Object.assign(api.current.state.drawable.brushes, BRUSHES)
    // Redraw when the container changes size (eval bar toggled, layout change).
    const observer = new ResizeObserver(() => api.current?.redrawAll())
    observer.observe(el.current)
    return () => {
      observer.disconnect()
      api.current?.destroy()
    }
  }, [])

  // Sync props to chessground on every change.
  useEffect(() => {
    const turn = turnOf(fen)
    const canMove = movableColor === 'both' || movableColor === turn
    api.current?.set({
      fen,
      orientation,
      turnColor: turn,
      check: inCheck(fen) ? turn : false,
      lastMove: lastMove ? ([lastMove.slice(0, 2), lastMove.slice(2, 4)] as Key[]) : undefined,
      movable: {
        color: canMove ? turn : undefined,
        dests: canMove ? (legalDests(fen) as Map<Key, Key[]>) : new Map(),
        events: {
          after: (orig, dest) => {
            if (isPromotion(fen, orig, dest)) setPromotion({ from: orig, to: dest })
            else onMoveRef.current?.(orig + dest)
          },
        },
      },
    })
  }, [fen, orientation, lastMove, movableColor, resetKey])

  useEffect(() => {
    api.current?.setAutoShapes(shapes ?? [])
  }, [shapes])

  const choosePromotion = (piece: string) => {
    if (promotion) onMoveRef.current?.(promotion.from + promotion.to + piece)
    setPromotion(null)
  }

  return (
    <div className="relative aspect-square w-full" data-testid="board">
      <div ref={el} className="h-full w-full" />
      {promotion && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose promotion piece"
          // The panel stays until a piece is chosen: closing it without one left the pawn
          // stuck on the last rank with the board locked.
          className="absolute inset-0 z-10 flex items-center justify-center bg-[#0c111e]/50 backdrop-blur-[2px]"
        >
          <div className="flex gap-2 rounded-xl bg-surface p-3 shadow-float">
            {PROMOTIONS.map(([p, glyph, name], i) => (
              <button
                key={p}
                aria-label={name}
                autoFocus={i === 0}
                className="h-14 w-14 rounded-lg text-4xl hover:bg-hover"
                onClick={() => choosePromotion(p)}
              >
                {glyph}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
