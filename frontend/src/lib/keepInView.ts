// SPDX-License-Identifier: GPL-3.0-or-later
// Popup menus are placed next to what opened them; on a phone that can put part of them
// off the side of the screen. This slides a menu sideways until it fits.

const MARGIN = 8

/** How far (px) to move a box sideways so it sits inside [MARGIN, width - MARGIN]. */
export function sideShift(left: number, right: number, width: number): number {
  if (right - left > width - 2 * MARGIN) return MARGIN - left // too wide: line up the left edge
  if (left < MARGIN) return MARGIN - left
  if (right > width - MARGIN) return width - MARGIN - right
  return 0
}

/** Moves an open menu sideways, by its CSS translate, so it is fully on screen. */
export function keepInView(el: HTMLElement | null) {
  if (!el) return
  el.style.translate = ''
  const r = el.getBoundingClientRect()
  const width = document.documentElement.clientWidth || window.innerWidth
  const dx = sideShift(r.left, r.right, width)
  if (dx) el.style.translate = `${Math.round(dx)}px 0`
}
