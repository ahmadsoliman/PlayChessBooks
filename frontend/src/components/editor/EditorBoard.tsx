// SPDX-License-Identifier: GPL-3.0-or-later
// chessground in editing mode: drag to move, drag off to delete, tap to place or erase, and
// drag new pieces in from the trays (chessground's own dragNewPiece, as the Lichess editor).
import { Chessground } from '@lichess-org/chessground'
import { dragNewPiece } from '@lichess-org/chessground/drag'
import { eventPosition } from '@lichess-org/chessground/util'
import type { Api } from '@lichess-org/chessground/api'
import type { Key, Piece } from '@lichess-org/chessground/types'
import '@lichess-org/chessground/assets/chessground.base.css'
import '../../styles/board.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import { useEffect, useRef, type MutableRefObject } from 'react'
import type { Color } from '../../lib/position'

/** What a tap on the board does: move pieces, place a piece, or erase. */
export type Tool = { kind: 'move' } | { kind: 'place'; piece: Piece } | { kind: 'erase' }

/** Starts dragging a new piece from outside the board (a tray) at a mouse or touch event. */
export type StartDrag = (piece: Piece, e: MouseEvent | TouchEvent) => void

export interface EditorBoardProps {
  /** Set to a function that starts dragging a new piece onto this board. */
  dragRef?: MutableRefObject<StartDrag | null>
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
  dragRef,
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
    const refreshBounds = (e: MouseEvent | TouchEvent) => {
      cg.state.dom.bounds.clear()
      // Tap-to-place is done here, not by chessground's drop mode, which only drops on an
      // empty square and can be swallowed by a drag left over from a tray: a new piece
      // replaces whatever stands on the square, the same in every browser.
      const t = toolRef.current
      if (t.kind !== 'place' || ('button' in e && e.button !== 0)) return
      const pos = eventPosition(e)
      const key = pos && cg.getKeyAtDomPos(pos)
      if (!key) return
      e.preventDefault() // a touch makes no mouse events after it
      e.stopPropagation()
      const there = cg.state.pieces.get(key)
      if (there?.role === t.piece.role && there.color === t.piece.color) return
      cg.setPieces(new Map([[key, t.piece]]))
      onChangeRef.current(cg.getFen())
    }
    wrap.addEventListener('mousedown', refreshBounds, { capture: true })
    wrap.addEventListener('touchstart', refreshBounds, { capture: true, passive: false })
    if (dragRef)
      dragRef.current = (piece, e) => {
        cg.state.dom.bounds.clear()
        // force: a dropped piece replaces one already on the square.
        dragNewPiece(cg.state, piece, e, true)
      }
    return () => {
      if (dragRef) dragRef.current = null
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

  // Placing is handled by the press listener above; moving and erasing use chessground.
  useEffect(() => {
    const cg = api.current
    if (!cg) return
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
