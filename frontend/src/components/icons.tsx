// SPDX-License-Identifier: GPL-3.0-or-later
// Small line icons for icon buttons (library actions). 20 px, drawn with currentColor.
import type { ReactNode } from 'react'

function Icon({
  children,
  className = 'h-[18px] w-[18px]',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

export const PencilIcon = () => (
  <Icon>
    <path d="M13.5 3.5l3 3L7 16H4v-3z" />
    <path d="M11.5 5.5l3 3" />
  </Icon>
)

export const TrashIcon = () => (
  <Icon>
    <path d="M3.5 5.5h13M8 5.5V4h4v1.5M5.5 5.5l.8 10.5h7.4l.8-10.5M8.5 8.5v5M11.5 8.5v5" />
  </Icon>
)

export const BookIcon = () => (
  <Icon>
    <path d="M10 5.5C8.5 4.3 6.5 4 3.5 4v11c3 0 5 .3 6.5 1.5 1.5-1.2 3.5-1.5 6.5-1.5V4c-3 0-5 .3-6.5 1.5zM10 5.5v11" />
  </Icon>
)

export const ChevronIcon = ({ open }: { open: boolean }) => (
  <Icon
    className={`h-4 w-4 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
  >
    <path d="M7.5 4.5L13 10l-5.5 5.5" />
  </Icon>
)

/** A round icon button with a tooltip; `label` is also its accessible name. */
export const ICON_BUTTON =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-focus'

export const DownloadIcon = () => (
  <Icon>
    <path d="M10 3.5v9M6 8.5l4 4 4-4M4 15.5h12" />
  </Icon>
)

export const LinkIcon = () => (
  <Icon>
    <path d="M8.5 11.5a3 3 0 004.2 0l2.6-2.6a3 3 0 00-4.2-4.2l-1 1M11.5 8.5a3 3 0 00-4.2 0l-2.6 2.6a3 3 0 004.2 4.2l1-1" />
  </Icon>
)
