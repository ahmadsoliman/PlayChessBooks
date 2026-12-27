// SPDX-License-Identifier: GPL-3.0-or-later
// The menu of a lesson's border on a PDF page (PRD §24.2). It opens where the reader clicked,
// on whichever page and part of the lesson that is, and never moves the page. It is laid out on
// the page itself, so it scrolls with the text it belongs to.
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { menuHeight, placeMenu, type Area } from '../../lib/placeMenu'

/** Which border's menu is open, and where: a point on the page, in page fractions. */
export interface MenuSpot {
  id: string // the region
  page: number
  part: number // which of the region's parts
  x: number
  y: number
  /** Opened with a key: the point is the border's corner, not a place the reader chose. */
  byKey?: boolean
}

/** The `id` of the menu for a place on the page outside every border. */
export const PAGE_SPOT = 'page'

interface Props {
  spot: MenuSpot
  label: string
  /** The page's width: the menu follows its point when the page changes size. */
  width: number
  /** The part of the screen the menu may use. */
  area: () => Area
  /** Whether the border is being adjusted: the menu then has other buttons, and another size. */
  adjusting: boolean
  children: ReactNode
}

export function RegionMenu({ spot, label, width, area, adjusting, children }: Props) {
  const menu = useRef<HTMLDivElement>(null)

  const place = useCallback(
    (follow: boolean) => {
      const el = menu.current
      const page = el?.offsetParent?.getBoundingClientRect()
      if (!el || !page) return
      const room = area()
      el.style.maxHeight = `${menuHeight(room)}px`
      const { left, top } = placeMenu(
        { x: page.left + spot.x * page.width, y: page.top + spot.y * page.height },
        el.getBoundingClientRect(),
        room,
        follow,
      )
      el.style.left = `${left - page.left}px`
      el.style.top = `${top - page.top}px`
    },
    [spot, area],
  )

  useLayoutEffect(() => place(false), [place, adjusting])

  // After a zoom or a turned phone, once the book has scrolled back to the reader's place.
  const placedAt = useRef(width)
  useEffect(() => {
    if (placedAt.current === width) return
    placedAt.current = width
    place(true)
  }, [place, width])

  return (
    <div
      ref={menu}
      role="dialog"
      aria-label={label}
      className="absolute z-20 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 text-ink shadow-lift"
    >
      {children}
    </div>
  )
}
