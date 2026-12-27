// SPDX-License-Identifier: GPL-3.0-or-later
// Which page of the book the reader is on, read from the scroll position, and keeping
// that place when the pages change size (zoom, a scroll bar appearing, a rotated phone).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export const pageElement = (page: number) => document.getElementById(`page-${page}`)

/** The reading line: a third of the way down the part of the screen below the header. */
function readingLine(header: HTMLElement | null) {
  const top = header?.getBoundingClientRect().bottom ?? 0
  return top + (window.innerHeight - top) * 0.3
}

/** The page under `line`: the first page whose bottom is below it (pages are in order). */
export function pageAt(
  line: number,
  count: number,
  rect = (p: number) => pageElement(p)?.getBoundingClientRect(),
) {
  let lo = 1
  let hi = count
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const r = rect(mid)
    if (!r) return lo
    if (r.bottom > line) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** Space left between the header and a border that starts right below it. */
const GAP = 12

/**
 * How far to scroll so that a border at `r` is in view between `top` and `bottom` (0: it is
 * already). One that fits goes in the middle; a taller one starts at the top, since a lesson
 * is read from its start.
 */
export function scrollToShow(
  r: { top: number; bottom: number },
  top: number,
  bottom: number,
): number {
  if (r.top >= top && r.bottom <= bottom) return 0
  const height = r.bottom - r.top
  if (height > bottom - top - 2 * GAP) return r.top - top - GAP
  return r.top - (top + (bottom - top - height) / 2)
}

interface Options {
  count: number
  /** False until the pages are laid out at their real size. */
  ready: boolean
  /** The page to open at. */
  start: number
  /** Something that changes whenever the pages change size (their width). */
  size: number
  header: RefObject<HTMLElement | null>
  /** Called once, right after opening at `start`; it may scroll on to a place on that page. */
  onOpened?: () => void
}

export function usePageScroll({ count, ready, start, size, header, onOpened }: Options) {
  const [current, setCurrent] = useState(start)
  // Where the reader is: a page, and how far down it the reading line is (0 to 1).
  const place = useRef({ page: start, frac: 0 })
  const pending = useRef<number | null>(start)
  const opened = useRef(onOpened)
  useLayoutEffect(() => {
    opened.current = onOpened
  })

  const measure = useCallback(() => {
    const line = readingLine(header.current)
    const page = pageAt(line, count)
    const r = pageElement(page)?.getBoundingClientRect()
    if (!r) return
    place.current = { page, frac: Math.min(1, Math.max(0, (line - r.top) / r.height)) }
    setCurrent(page)
  }, [count, header])

  // Open at the start page, then keep the reader's place whenever the pages change size.
  useLayoutEffect(() => {
    if (!ready) return
    if (pending.current !== null) {
      pageElement(pending.current)?.scrollIntoView({ block: 'start' })
      pending.current = null
      opened.current?.()
      // Last, so the place kept when the pages change size (a scroll bar that appears) is where
      // the reader was taken, not the top of the page.
      measure()
      return
    }
    const { page, frac } = place.current
    const r = pageElement(page)?.getBoundingClientRect()
    if (!r) return
    window.scrollBy({ top: r.top + frac * r.height - readingLine(header.current) })
  }, [ready, size, measure, header])

  useEffect(() => {
    if (!ready) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [ready, measure])

  const goTo = useCallback(
    (page: number, smooth = true) => {
      const p = Math.min(Math.max(1, page), count)
      pageElement(p)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
    },
    [count],
  )

  return { current, goTo }
}
