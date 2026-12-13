// SPDX-License-Identifier: GPL-3.0-or-later
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useRef } from 'react'

const squares = (uci?: string | null): Key[] | undefined =>
  uci ? [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key] : undefined

/** A small view-only board for library cards and the move preview. */
export function MiniBoard({
  fen,
  orientation = 'white',
  lastMove,
}: {
  fen: string
  orientation?: 'white' | 'black'
  lastMove?: string | null
}) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      fen,
      orientation,
      lastMove: squares(lastMove),
      viewOnly: true,
      coordinates: false,
      drawable: { enabled: false, visible: false },
    })
    return () => api.current?.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    api.current?.set({ fen, orientation, lastMove: squares(lastMove) })
  }, [fen, orientation, lastMove])
  return (
    <div className="aspect-square w-full">
      <div ref={el} className="h-full w-full" />
    </div>
  )
}
