// SPDX-License-Identifier: GPL-3.0-or-later
// Crop a book page photo down to one lesson (the diagram and its text) before it is read.
// Drag a corner or an edge to resize, drag inside to move; the arrow keys do the same.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { dragCrop, type Crop, type Grip } from '../../lib/crop'

const pct = (v: number) => `${v * 100}%`

const GRIPS: { grip: Exclude<Grip, 'move'>; label: string; x: number; y: number }[] = [
  // Edges first, so the corners sit on top where they overlap on a small crop.
  { grip: 'n', label: 'top edge', x: 0.5, y: 0 },
  { grip: 's', label: 'bottom edge', x: 0.5, y: 1 },
  { grip: 'w', label: 'left edge', x: 0, y: 0.5 },
  { grip: 'e', label: 'right edge', x: 1, y: 0.5 },
  { grip: 'nw', label: 'top left corner', x: 0, y: 0 },
  { grip: 'ne', label: 'top right corner', x: 1, y: 0 },
  { grip: 'sw', label: 'bottom left corner', x: 0, y: 1 },
  { grip: 'se', label: 'bottom right corner', x: 1, y: 1 },
]

const CURSOR: Record<Grip, string> = {
  move: 'cursor-move',
  n: 'cursor-ns-resize',
  s: 'cursor-ns-resize',
  e: 'cursor-ew-resize',
  w: 'cursor-ew-resize',
  nw: 'cursor-nwse-resize',
  se: 'cursor-nwse-resize',
  ne: 'cursor-nesw-resize',
  sw: 'cursor-nesw-resize',
}

const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

interface Props {
  src: string
  /** Text for the image; the page import shows a page, the board editor a board. */
  alt?: string
  crop: Crop
  onChange: (crop: Crop) => void
}

export function PhotoCropper({ src, crop, onChange, alt = 'Selected page' }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ grip: Grip; x: number; y: number; start: Crop; id: number } | null>(null)
  const [active, setActive] = useState<Grip | null>(null)
  const [broken, setBroken] = useState(false)

  if (broken)
    return (
      <p className="text-sm text-ink-faint" data-testid="crop-unavailable">
        This photo can't be shown here, so it can't be cropped. The whole photo will be read.
      </p>
    )

  const down = (grip: Grip) => (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { grip, x: e.clientX, y: e.clientY, start: crop, id: e.pointerId }
    setActive(grip)
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId || !frame.current) return
    const r = frame.current.getBoundingClientRect()
    onChange(dragCrop(d.start, d.grip, (e.clientX - d.x) / r.width, (e.clientY - d.y) / r.height))
  }
  const up = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    setActive(null)
  }
  const key = (grip: Grip) => (e: KeyboardEvent) => {
    const k = KEYS[e.key]
    if (!k) return
    e.preventDefault()
    const step = e.shiftKey ? 0.05 : 0.01
    onChange(dragCrop(crop, grip, k[0] * step, k[1] * step))
  }
  const handlers = (grip: Grip) => ({
    onPointerDown: down(grip),
    onPointerMove: move,
    onPointerUp: up,
    onPointerCancel: up,
    onKeyDown: key(grip),
  })

  const [x0, y0, x1, y1] = crop
  const shade = 'pointer-events-none absolute bg-black/55'

  return (
    <div
      role="group"
      aria-label="Crop the photo"
      data-testid="photo-cropper"
      data-crop={crop.map((v) => v.toFixed(3)).join(',')}
      className="relative mx-auto w-fit touch-none select-none"
    >
      <div ref={frame} className="relative">
        <img
          src={src}
          alt={alt}
          draggable={false}
          onError={() => setBroken(true)}
          className="block max-h-[min(65dvh,36rem)] w-auto max-w-full rounded-lg shadow-lift"
        />
        {/* Dim what is cut away. */}
        <div className={`${shade} inset-x-0 top-0 rounded-t-lg`} style={{ height: pct(y0) }} />
        <div
          className={`${shade} inset-x-0 bottom-0 rounded-b-lg`}
          style={{ height: pct(1 - y1) }}
        />
        <div
          className={`${shade} left-0`}
          style={{ top: pct(y0), height: pct(y1 - y0), width: pct(x0) }}
        />
        <div
          className={`${shade} right-0`}
          style={{ top: pct(y0), height: pct(y1 - y0), width: pct(1 - x1) }}
        />

        <div
          role="button"
          tabIndex={0}
          aria-label="Crop area: drag to move, or use the arrow keys"
          data-testid="crop-frame"
          {...handlers('move')}
          className={`absolute border-2 border-marker outline-1 outline-black/40 focus-visible:outline-2 focus-visible:outline-focus ${CURSOR.move}`}
          style={{ left: pct(x0), top: pct(y0), width: pct(x1 - x0), height: pct(y1 - y0) }}
        >
          {/* Thirds, while dragging, to help line up the diagram. */}
          {active && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              {[1, 2].map((i) => (
                <div key={`v${i}`}>
                  <span
                    className="absolute inset-y-0 w-px bg-marker/60"
                    style={{ left: pct(i / 3) }}
                  />
                  <span
                    className="absolute inset-x-0 h-px bg-marker/60"
                    style={{ top: pct(i / 3) }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {GRIPS.map(({ grip, label, x, y }) => {
          const corner = grip.length === 2
          return (
            <div
              key={grip}
              role="button"
              tabIndex={0}
              aria-label={`Crop ${label}: drag, or use the arrow keys`}
              data-testid={`crop-${grip}`}
              {...handlers(grip)}
              // A 44 px touch target, centred on the corner or the middle of the edge.
              className={`group absolute z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-focus ${CURSOR[grip]}`}
              style={{ left: pct(x0 + (x1 - x0) * x), top: pct(y0 + (y1 - y0) * y) }}
            >
              <span
                aria-hidden="true"
                className={`block rounded-full border-2 border-on-marker/70 bg-marker shadow-lift transition-transform group-hover:scale-110 ${
                  active === grip ? 'scale-125' : ''
                } ${corner ? 'h-4 w-4' : grip === 'n' || grip === 's' ? 'h-2.5 w-7' : 'h-7 w-2.5'}`}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
