// SPDX-License-Identifier: GPL-3.0-or-later
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import { useEffect, useRef } from 'react'

/** A small view-only board for library cards. */
export function MiniBoard({ fen }: { fen: string }) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      fen,
      viewOnly: true,
      coordinates: false,
      drawable: { enabled: false, visible: false },
    })
    return () => api.current?.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    api.current?.set({ fen })
  }, [fen])
  return (
    <div className="aspect-square w-full">
      <div ref={el} className="h-full w-full" />
    </div>
  )
}
