// SPDX-License-Identifier: GPL-3.0-or-later
// The guided tours' memory (which ones the reader has skipped or finished) and geometry (what is
// on screen of the things a step points at, and where its card goes).
import { onScreen, type Area } from './placeMenu'
import { repo } from './repo'

// ---- Memory --------------------------------------------------------------------------------

/** The setting that remembers a tour, in the account; the same with "pcb-" in this browser. */
const keyOf = (id: string) => `tour:${id}`

/** Seen since the page was loaded: also when the browser keeps nothing (private mode). */
const seenNow = new Set<string>()

function noteHere(id: string) {
  seenNow.add(id)
  try {
    localStorage.setItem(`pcb-${keyOf(id)}`, '1')
  } catch {
    // Private mode: the account setting still remembers.
  }
}

/** Whether the reader has skipped or finished this tour: in this browser, or anywhere with their
 * account. Signed out there is only the browser. Rejects when the account can't be asked. */
export async function tourSeen(id: string, signedIn: boolean): Promise<boolean> {
  if (seenNow.has(id)) return true
  try {
    if (localStorage.getItem(`pcb-${keyOf(id)}`)) return true
  } catch {
    // No local storage: the account setting decides.
  }
  if (!signedIn) return false
  const seen = Boolean(await repo().getSetting<boolean>(keyOf(id)))
  if (seen) noteHere(id)
  return seen
}

/** The tour was skipped or finished: it doesn't open by itself again. */
export async function markTourSeen(id: string, signedIn: boolean): Promise<void> {
  noteHere(id)
  // Without a connection this browser still remembers.
  if (signedIn)
    await repo()
      .putSettings([{ key: keyOf(id), value: true }])
      .catch(() => undefined)
}

// ---- Geometry ------------------------------------------------------------------------------

interface Size {
  width: number
  height: number
}

/** How much of a thing must show, across and down, to point at it (all of it when smaller). */
const ENOUGH = 40

const meet = (a: Area, b: Area): Area => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

/** What the reader sees of an element: inside the window, the boxes it scrolls in, and below the
 * screen's header. Null when that is too little to point at. */
export function seenPart(el: Element): Area | null {
  const whole = el.getBoundingClientRect()
  if (!whole.width || !whole.height) return null
  let area = onScreen(whole)
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p)
    if (overflowX !== 'visible' || overflowY !== 'visible')
      area = meet(area, p.getBoundingClientRect())
  }
  const header = document.querySelector('header')
  if (header && !header.contains(el))
    area = { ...area, top: Math.max(area.top, header.getBoundingClientRect().bottom) }
  const enough = (shown: number, size: number) => shown >= Math.min(ENOUGH, size) - 1
  return enough(area.right - area.left, whole.width) && enough(area.bottom - area.top, whole.height)
    ? { left: area.left, top: area.top, right: area.right, bottom: area.bottom }
    : null
}

/** Everything on the page marked `data-tour="name"`; for "a|b", first the a's, then the b's. */
export const marked = (name: string): HTMLElement[] =>
  name.split('|').flatMap((n) => [...document.querySelectorAll<HTMLElement>(`[data-tour="${n}"]`)])

/** The first of them that the reader can see, and what shows of it. */
export function findSeen(name: string): { el: HTMLElement; area: Area } | null {
  for (const el of marked(name)) {
    const area = seenPart(el)
    if (area) return { el, area }
  }
  return null
}

/** Room between the card and the edges of the window, and between it and what is lit. */
const EDGE = 12
const GAP = 12

const size = (a: Area) => Math.max(0, a.right - a.left) * Math.max(0, a.bottom - a.top)

/** The card's top left corner: next to what is lit (the first thing, if it can) without covering
 * it, or where it covers the least of it; in the middle of the window when nothing is. */
export function placeCard(
  lit: Area[],
  card: Size,
  view: Size,
  rtl = false,
): { left: number; top: number } {
  const maxLeft = Math.max(EDGE, view.width - card.width - EDGE)
  const maxTop = Math.max(EDGE, view.height - card.height - EDGE)
  const at = (left: number, top: number) => ({
    left: Math.round(Math.min(Math.max(EDGE, left), maxLeft)),
    top: Math.round(Math.min(Math.max(EDGE, top), maxTop)),
  })
  const middle = at((view.width - card.width) / 2, (view.height - card.height) / 2)
  if (!lit.length) return middle

  const all = lit.reduce((a, b) => ({
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }))
  const around = (a: Area) => {
    const x = (a.left + a.right - card.width) / 2
    const y = (a.top + a.bottom - card.height) / 2
    const right = at(a.right + GAP, y)
    const left = at(a.left - GAP - card.width, y)
    return [
      at(x, a.bottom + GAP),
      at(x, a.top - GAP - card.height),
      ...(rtl ? [left, right] : [right, left]),
    ]
  }
  const places = [...lit.flatMap(around), ...around(all), at(middle.left, maxTop)]
  const covered = ({ left, top }: { left: number; top: number }) => {
    const box = { left, top, right: left + card.width, bottom: top + card.height }
    // As shares: a corner of a whole page is a smaller loss than half a menu.
    return lit.reduce((sum, a) => sum + size(meet(box, a)) / (size(a) || 1), 0)
  }
  return places.reduce((best, p) => (covered(p) < covered(best) ? p : best))
}
