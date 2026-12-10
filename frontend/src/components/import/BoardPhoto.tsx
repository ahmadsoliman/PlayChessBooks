// SPDX-License-Identifier: GPL-3.0-or-later
// The user's photo, zoomed in on the diagram, to compare with the read position (PRD §22.3).
import { useState } from 'react'

import { padBox, type Box } from '../../lib/boardPhoto'

/** Shows only the board part of the photo, with a switch to see the whole photo. */
export function BoardPhoto({ src, box }: { src: string; box?: Box | null }) {
  const [full, setFull] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const crop = box && size && !full ? padBox(box) : null

  const img = (
    <img
      src={src}
      alt={crop ? 'The diagram in your photo' : 'Your photo'}
      onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      className={
        crop
          ? 'absolute max-w-none'
          : `max-h-80 rounded-lg shadow-lift ${box && !size && !full ? 'invisible' : ''}`
      }
      style={
        crop
          ? {
              width: `${100 / (crop[2] - crop[0])}%`,
              left: `${(-100 * crop[0]) / (crop[2] - crop[0])}%`,
              top: `${(-100 * crop[1]) / (crop[3] - crop[1])}%`,
            }
          : undefined
      }
    />
  )

  return (
    <figure>
      {crop && size ? (
        <div
          data-testid="board-photo-crop"
          className="relative w-full max-w-56 overflow-hidden lg:max-w-80 rounded-lg shadow-lift"
          style={{
            aspectRatio: `${(crop[2] - crop[0]) * size.w} / ${(crop[3] - crop[1]) * size.h}`,
          }}
        >
          {img}
        </div>
      ) : (
        img
      )}
      {box && (
        <button
          type="button"
          onClick={() => setFull(!full)}
          className="mt-1.5 text-sm text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink"
        >
          {full ? 'Show only the board' : 'Show the whole photo'}
        </button>
      )}
    </figure>
  )
}
