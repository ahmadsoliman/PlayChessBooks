// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import {
  previewPlace,
  previewTarget,
  useMovePreviewOn,
  type PreviewTarget,
} from '../lib/movePreview'
import type { Color } from '../lib/position'
import { MiniBoard } from './MiniBoard'

const SIZE = 184

/**
 * A small board under the mouse with the position after the move it is over: moves in the
 * author's text, the move tree, key moments, the game's moves and the engine's lines. Mouse
 * only: a tap on a phone already plays the move on the big board. Readers can turn it off in
 * account settings or the "?" sheet.
 */
export function MovePreview({ orientation }: { orientation: Color }) {
  const [shown, setShown] = useState<(PreviewTarget & { x: number; y: number }) | null>(null)
  const on = useMovePreviewOn()
  useEffect(() => {
    if (!on) return
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons) return setShown(null)
      const t = previewTarget(e.target)
      setShown((old) =>
        !t
          ? null
          : old &&
              old.fen === t.fen &&
              Math.abs(old.x - e.clientX) + Math.abs(old.y - e.clientY) < 2
            ? old
            : { ...t, x: e.clientX, y: e.clientY },
      )
    }
    const hide = () => setShown(null)
    // Text scrolling under a still pointer: show the move now under it, if any.
    const rescan = () =>
      setShown((old) => {
        if (!old) return old
        const t = previewTarget(document.elementFromPoint(old.x, old.y))
        return t ? { ...old, ...t } : null
      })
    document.addEventListener('pointermove', hover)
    document.addEventListener('pointerover', hover)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('pointerleave', hide)
    window.addEventListener('scroll', rescan, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('pointermove', hover)
      document.removeEventListener('pointerover', hover)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('pointerleave', hide)
      window.removeEventListener('scroll', rescan, true)
      window.removeEventListener('blur', hide)
    }
  }, [on])
  if (!shown) return null
  const { left, top } = previewPlace(shown.x, shown.y, SIZE, {
    width: window.innerWidth,
    height: window.innerHeight,
  })
  return (
    <div
      aria-hidden="true"
      data-testid="move-preview"
      data-fen={shown.fen}
      className="pointer-events-none fixed z-50 overflow-hidden rounded-lg border border-line-strong bg-surface p-1 shadow-float"
      style={{ left, top, width: SIZE }}
    >
      <MiniBoard fen={shown.fen} orientation={orientation} lastMove={shown.move} />
    </div>
  )
}
