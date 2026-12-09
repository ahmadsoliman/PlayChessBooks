// SPDX-License-Identifier: GPL-3.0-or-later
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.brown.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../hooks/useMotion'
import { BRUSHES } from '../../lib/brushes'
import type { Color } from '../../lib/position'

/** A view-only board for the landing page demos. Decorative: the text beside it says the same. */
export function DemoBoard({
  fen,
  lastMove,
  shapes,
  orientation = 'white',
}: {
  fen: string
  lastMove?: string
  shapes?: DrawShape[]
  orientation?: Color
}) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      viewOnly: true,
      coordinates: false,
      drawable: { enabled: false, visible: true },
    })
    Object.assign(api.current.state.drawable.brushes, BRUSHES)
    const observer = new ResizeObserver(() => api.current?.redrawAll())
    observer.observe(el.current)
    return () => {
      observer.disconnect()
      api.current?.destroy()
    }
  }, [])
  useEffect(() => {
    api.current?.set({
      fen,
      orientation,
      animation: { enabled: !reduced, duration: 350 },
      lastMove: lastMove ? ([lastMove.slice(0, 2), lastMove.slice(2, 4)] as Key[]) : undefined,
    })
    api.current?.setAutoShapes(shapes ?? [])
  }, [fen, lastMove, shapes, orientation, reduced])
  return (
    <div className="aspect-square w-full" aria-hidden="true">
      <div ref={el} className="h-full w-full" />
    </div>
  )
}
