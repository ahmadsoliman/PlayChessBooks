// SPDX-License-Identifier: GPL-3.0-or-later
// Hover a move to see the board after it (components/MovePreview.tsx). Any element that shows a
// move carries the position after it in data attributes; one listener shows the small board.
// On by default; the choice is kept in this browser (account settings and the "?" sheet).
import { useSyncExternalStore } from 'react'

const KEY = 'pcb-move-preview'

// The choice when the browser won't store it (private mode): it lasts for this page only.
let unsaved: boolean | null = null
const listeners = new Set<() => void>()

export function movePreviewOn(): boolean {
  if (unsaved !== null) return unsaved
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setMovePreviewOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
    unsaved = null
  } catch {
    unsaved = on
  }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useMovePreviewOn(): boolean {
  return useSyncExternalStore(subscribe, movePreviewOn, () => true)
}

/** Attributes for an element that shows a move: the FEN after it and the move in UCI. */
export function previewProps(fen: string | null | undefined, uci?: string | null) {
  if (!fen) return {}
  return { 'data-preview-fen': fen, ...(uci ? { 'data-preview-move': uci } : {}) }
}

export interface PreviewTarget {
  fen: string
  move: string | null
}

/** The move preview under an element, if it (or an element around it) shows a move. */
export function previewTarget(el: EventTarget | null): PreviewTarget | null {
  if (!(el instanceof Element)) return null
  const t = el.closest<HTMLElement>('[data-preview-fen]')
  if (!t) return null
  return { fen: t.dataset.previewFen!, move: t.dataset.previewMove ?? null }
}

/** Where the board goes: under the pointer, kept on screen (above it near the bottom). */
export function previewPlace(
  x: number,
  y: number,
  size: number,
  view: { width: number; height: number },
): { left: number; top: number } {
  const gap = 18
  const left = Math.min(Math.max(8, x - size / 2), Math.max(8, view.width - size - 8))
  const below = y + gap
  const top = below + size + 8 <= view.height ? below : Math.max(8, y - gap - size)
  return { left, top }
}
