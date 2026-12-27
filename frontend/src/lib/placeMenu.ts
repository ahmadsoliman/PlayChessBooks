// SPDX-License-Identifier: GPL-3.0-or-later
// Where a menu goes that opens at a click: beside the point, turned to the side with room, and
// fully inside the part of the screen it may use.

export interface Area {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Point {
  x: number
  y: number
}

/** Room left between the menu and the edges of the area. */
const MARGIN = 4
/** Room between the point and the menu, so a second tap doesn't land on its first button. */
const GAP = 4
/** How far inside a border's corner the menu starts when there was no click. */
const INSET = 8

const within = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))

/** The part of `area` that is on screen now, also when the reader has pinched to zoom in. */
export function onScreen(area: Area): Area {
  const v = window.visualViewport
  const left = v?.offsetLeft ?? 0
  const top = v?.offsetTop ?? 0
  return {
    left: Math.max(area.left, left),
    top: Math.max(area.top, top),
    right: Math.min(area.right, left + (v?.width ?? window.innerWidth)),
    bottom: Math.min(area.bottom, top + (v?.height ?? window.innerHeight)),
  }
}

/** The point a border's menu opens at: the click or tap, or, opened from the keyboard, the top
 * left corner of the border (of what is on screen of it). */
export function openingPoint(
  e: { clientX: number; clientY: number; keyboard: boolean },
  border: Area,
  area: Area,
): Point {
  const seen =
    e.clientX >= area.left &&
    e.clientX <= area.right &&
    e.clientY >= area.top &&
    e.clientY <= area.bottom
  if (seen && !e.keyboard) return { x: e.clientX, y: e.clientY }
  return {
    x: within(border.left + INSET, area.left, area.right),
    y: within(border.top + INSET, area.top, area.bottom),
  }
}

/** One axis: after the point if it fits there, else before it, else against the far edge. */
function along(p: number, size: number, lo: number, hi: number): number {
  const after = p + GAP
  if (after + size <= hi) return Math.max(after, lo)
  const before = p - GAP - size
  if (before >= lo) return Math.min(before, hi - size)
  return Math.max(lo, hi - size)
}

/** The top left corner of a menu of this size opened at `at`. With `follow` (the page changed
 * size under an open menu) it stays with its point when that went off screen, on the side
 * nearest the screen. */
export function placeMenu(
  at: Point,
  size: { width: number; height: number },
  area: Area,
  follow = false,
): { left: number; top: number } {
  const axis = (p: number, length: number, lo: number, hi: number) => {
    if (follow && p < lo) return p + GAP
    if (follow && p > hi) return p - GAP - length
    return along(p, length, lo + MARGIN, hi - MARGIN)
  }
  return {
    left: axis(at.x, size.width, area.left, area.right),
    top: axis(at.y, size.height, area.top, area.bottom),
  }
}

/** The tallest a menu may be in `area`; a longer one scrolls (a phone on its side). */
export const menuHeight = (area: Area) => Math.max(120, area.bottom - area.top - 2 * MARGIN)
