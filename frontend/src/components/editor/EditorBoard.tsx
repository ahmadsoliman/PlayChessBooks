// SPDX-License-Identifier: GPL-3.0-or-later
// chessground in editing mode: drag to move, drag off to delete, tap to place or erase.
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Key, Piece } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.brown.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import { useEffect, useRef } from 'react'
import type { Color } from '../../lib/position'

/** What a tap on the board does: move pieces, place a piece, or erase. */
export type Tool = { kind: 'move' } | { kind: 'place'; piece: Piece } | { kind: 'erase' }

export interface EditorBoardProps {
  placement: string
  orientation: Color
  tool: Tool
  unsure?: string[]
  onChange: (placement: string) => void
}

export function EditorBoard({
  placement,
  orientation,
  tool,
  unsure = [],
  onChange,
}: EditorBoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onChangeRef = useRef(onChange)
  const toolRef = useRef(tool)
  useEffect(() => {
    onChangeRef.current = onChange
    toolRef.current = tool
  })

  useEffect(() => {
    if (!el.current) return
    const cg = Chessground(el.current, {
      fen: placement,
      orientation,
      autoCastle: false,
      highlight: { lastMove: false, check: false },
      movable: { free: true, color: 'both', showDests: false },
      premovable: { enabled: false },
      draggable: { deleteOnDropOff: true },
      drawable: { enabled: false },
      animation: { enabled: false },
      events: {
        change: () => onChangeRef.current(cg.getFen()),
        select: (key: Key) => {
          const t = toolRef.current
          if (t.kind === 'erase') {
            cg.setPieces(new Map([[key, undefined]]))
            onChangeRef.current(cg.getFen())
          }
        },
      },
    })
    api.current = cg
    const observer = new ResizeObserver(() => cg.redrawAll())
    observer.observe(el.current)
    // chessground caches the board's position and only refreshes it on scroll or resize. The
    // problem list above the board changes height as pieces are placed, which moves the board
    // without either, so a tap would land on the wrong square. Refresh before every press.
    const wrap = el.current
    const refreshBounds = () => cg.state.dom.bounds.clear()
    wrap.addEventListener('mousedown', refreshBounds, { capture: true })
    wrap.addEventListener('touchstart', refreshBounds, { capture: true, passive: true })
    return () => {
      wrap.removeEventListener('mousedown', refreshBounds, { capture: true })
      wrap.removeEventListener('touchstart', refreshBounds, { capture: true })
      observer.disconnect()
      cg.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the board in sync with the position from outside (FEN field, Clear, photo).
  useEffect(() => {
    if (api.current && api.current.getFen() !== placement) api.current.set({ fen: placement })
  }, [placement])

  useEffect(() => {
    api.current?.set({ orientation })
  }, [orientation])

  // Placing uses chessground's drop mode; moving and erasing don't.
  useEffect(() => {
    const cg = api.current
    if (!cg) return
    // dropmode is not part of chessground's typed Config, so set it on the state.
    cg.state.dropmode =
      tool.kind === 'place' ? { active: true, piece: tool.piece } : { active: false }
    cg.set({
      selectable: { enabled: tool.kind === 'move' },
      draggable: { enabled: tool.kind === 'move' },
    })
  }, [tool])

  useEffect(() => {
    api.current?.setAutoShapes(unsure.map((s) => ({ orig: s as Key, brush: 'yellow' })))
  }, [unsure])

  return (
    <div className="aspect-square w-full" data-testid="editor-board">
      <div ref={el} className="h-full w-full" />
    </div>
  )
}
