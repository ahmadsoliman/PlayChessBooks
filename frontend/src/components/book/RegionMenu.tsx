// SPDX-License-Identifier: GPL-3.0-or-later
// The menu of a lesson's border on a PDF page (PRD §24.2). It opens where the reader clicked,
// on whichever page and part of the lesson that is, and never moves the page. It is laid out on
// the page itself, so it scrolls with the text it belongs to.
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { menuHeight, placeMenu, type Area } from '../../lib/placeMenu'
import { TOUR_DIALOG } from '../tour/Tour'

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

/** Marks the part of a page that borders are on. */
export const PAGE_LAYER = 'data-page-layer'

/** The `id` of the menu for a place on the page outside every border. */
export const PAGE_SPOT = 'page'

interface Props {
  spot: MenuSpot
  label: string
  /** The page's width: the menu follows its point when the page changes size. */
  width: number
  /** The part of the screen the menu may use. */
  area: () => Area
  /** The border is being adjusted: the menu then has other buttons, and Enter does this. */
  onSave?: () => void
  /** A click outside the menu, or Escape. */
  onClose: () => void
  children: ReactNode
}

export function RegionMenu({ spot, label, width, area, onSave, onClose, children }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const adjusting = !!onSave

  const on = useRef({ onSave, onClose })
  useEffect(() => {
    on.current = { onSave, onClose }
  })
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : document.body
      // A press on a page is the page's: it closes the menu, or moves it to another border. The
      // tour shows a menu, and closes it too.
      if (menu.current?.contains(at) || at.closest(`[${PAGE_LAYER}], [${TOUR_DIALOG}]`)) return
      // A border that is being adjusted stays so until it is saved or cancelled.
      if (!on.current.onSave) on.current.onClose()
    }
    const key = (e: KeyboardEvent) => {
      const { onSave, onClose } = on.current
      const at = e.target instanceof Element ? e.target : document.body
      if (e.key === 'Escape') onClose()
      // Enter on a button presses that button, and in a field it is the field's.
      else if (e.key === 'Enter' && onSave && !e.repeat && !at.closest('input, [role=dialog]')) {
        e.preventDefault()
        onSave()
      }
    }
    // Capturing: a key on the border itself must not press it as well.
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [])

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
      data-tour="border-menu"
      className="absolute z-20 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 text-ink shadow-lift"
    >
      {children}
    </div>
  )
}
