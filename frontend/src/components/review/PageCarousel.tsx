// SPDX-License-Identifier: GPL-3.0-or-later
// The page photos (or PDF parts) of a lesson, one big at a time, for checking moves against
// the book: arrows, thumbnails, ← → keys, a swipe on phones, and a tap to zoom in.
import { useEffect, useRef, useState } from 'react'

export function PageCarousel({ urls }: { urls: string[] }) {
  const [at, setAt] = useState(0)
  const [zoom, setZoom] = useState(false)
  const swipe = useRef<number | null>(null)
  const swiped = useRef(false)
  const go = (i: number) => {
    setAt((i + urls.length) % urls.length)
    setZoom(false)
  }

  useEffect(() => {
    if (urls.length < 2) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable]')) return
      if (e.key === 'ArrowLeft') setAt((i) => (i - 1 + urls.length) % urls.length)
      if (e.key === 'ArrowRight') setAt((i) => (i + 1) % urls.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [urls.length])

  if (!urls.length)
    return (
      <div className="flex h-full min-h-40 items-center justify-center rounded-2xl border border-dashed border-line bg-sunken p-6 text-center text-sm text-ink-soft">
        The page photo is only kept while you import it. Compare the text with your book.
      </div>
    )

  const arrow =
    'absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-surface/90 p-2 text-lg leading-none text-ink shadow-float hover:bg-surface'
  return (
    <figure className="flex h-full flex-col gap-2" aria-roledescription="carousel">
      <div
        className={`page-stage relative min-h-0 flex-1 overflow-auto rounded-2xl border border-line bg-sunken ${zoom ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
        onPointerDown={(e) => (swipe.current = e.clientX)}
        onPointerUp={(e) => {
          const from = swipe.current
          swipe.current = null
          swiped.current = false
          if (from === null || zoom || urls.length < 2) return
          if (Math.abs(e.clientX - from) > 50) swiped.current = true
          if (e.clientX - from > 50) go(at - 1)
          if (from - e.clientX > 50) go(at + 1)
        }}
      >
        <img
          key={urls[at]}
          src={urls[at]}
          alt={`Page part ${at + 1} of ${urls.length}`}
          data-testid="review-image"
          draggable={false}
          onClick={() => !swiped.current && setZoom((z) => !z)}
          className={
            zoom
              ? 'page-zoom-in max-w-none select-none'
              : 'page-fade-in mx-auto h-full w-full object-contain select-none'
          }
          style={zoom ? { width: '200%' } : undefined}
        />
        {urls.length > 1 && !zoom && (
          <>
            <button
              className={`${arrow} left-2`}
              aria-label="Previous part"
              onClick={() => go(at - 1)}
            >
              ‹
            </button>
            <button
              className={`${arrow} right-2`}
              aria-label="Next part"
              onClick={() => go(at + 1)}
            >
              ›
            </button>
          </>
        )}
        <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-surface/90 px-2.5 py-0.5 text-xs font-semibold text-ink shadow-float">
          {urls.length > 1 ? `Part ${at + 1} of ${urls.length}` : 'The page'}
          {zoom ? ' · zoomed' : ''}
        </span>
      </div>
      {urls.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Page parts">
          {urls.map((u, i) => (
            <button
              key={u}
              role="tab"
              aria-selected={i === at}
              aria-label={`Part ${i + 1}`}
              onClick={() => go(i)}
              className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-sunken ${i === at ? 'border-marker' : 'border-transparent opacity-70 hover:opacity-100'}`}
            >
              <img src={u} alt="" className="h-full w-full object-cover" draggable={false} />
            </button>
          ))}
        </div>
      )}
    </figure>
  )
}
