// SPDX-License-Identifier: GPL-3.0-or-later
// Finding lessons page by page, lazily (PRD §24.3): pages on screen first, then a few ahead,
// at most two requests at a time. Results are cached in the book record.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, detectRegions } from '../../lib/api'
import { isStale, keepIds, RULES, saveScan, type Book, type PageScan } from '../../lib/books'
import {
  forDetection,
  looksScanned,
  pageImage,
  pageTextLayer,
  type OpenBook,
  type PageTextLayer,
} from '../../lib/pdf'

const PARALLEL = 2

const without = (s: Record<number, PageStatus>, page: number) => {
  const next = { ...s }
  delete next[page]
  return next
}
/** The pages that need no (new) look. */
const lookedAt = (b: Pick<Book, 'rules' | 'pages'>) =>
  Object.keys(b.pages)
    .map(Number)
    .filter((p) => !isStale(b, b.pages[p]))

export const AHEAD = 3

export type PageStatus = 'finding' | 'failed'

export function useLessonFinder(
  book: Book,
  open: OpenBook,
  onScan: (page: number, scan: PageScan) => void,
) {
  const [status, setStatus] = useState<Record<number, PageStatus>>({})
  const [error, setError] = useState<string | null>(null)
  const queue = useRef<number[]>([])
  const running = useRef(0)
  const done = useRef(new Set(lookedAt(book)))
  const texts = useRef(new Map<number, PageTextLayer>())
  const latest = useRef(onScan)
  const pages = useRef(book.pages)
  useEffect(() => {
    latest.current = onScan
    pages.current = book.pages
  })
  // Set again on every mount: React's StrictMode (in development) unmounts and mounts once
  // more, and a flag left true would stop the finder for good.
  const stopped = useRef(false)
  useEffect(() => {
    stopped.current = false
    return () => {
      stopped.current = true
    }
  }, [])

  /** The page's own text, read once and kept in memory. */
  const textOf = useCallback(
    async (page: number) => {
      let layer = texts.current.get(page)
      if (!layer) {
        layer = await pageTextLayer(await open.doc.getPage(page))
        texts.current.set(page, layer)
      }
      return layer
    },
    [open],
  )

  const pumpRef = useRef<() => void>(() => {})
  const pump = useCallback(() => {
    while (running.current < PARALLEL && queue.current.length && !stopped.current) {
      const page = queue.current.shift()!
      if (done.current.has(page)) continue
      done.current.add(page)
      running.current++
      setStatus((s) => ({ ...s, [page]: 'finding' }))
      void (async () => {
        try {
          const pdfPage = await open.doc.getPage(page)
          const layer = await textOf(page)
          const text = looksScanned(layer.runs) ? undefined : forDetection(layer.runs)
          const found = await detectRegions(await pageImage(pdfPage), text)
          const scan = keepIds(pages.current[page], {
            regions: found.regions,
            lead: found.lead,
            leadParts: found.leadParts ?? (found.lead ? [found.lead] : []),
            leadContinues: found.leadContinues ?? false,
            gameLead: found.gameLead ?? null,
            rest: found.rest ?? [],
            rules: RULES,
          })
          await saveScan(book.id, page, scan)
          if (stopped.current) return
          latest.current(page, scan)
          setStatus((s) => without(s, page))
        } catch (e) {
          done.current.delete(page)
          if (stopped.current) return
          setStatus((s) => ({ ...s, [page]: 'failed' }))
          if (e instanceof ApiError && e.code === 'RATE_LIMITED') {
            setError('Too many pages for now. Lessons on more pages can be found a bit later.')
            queue.current = []
          }
        } finally {
          running.current--
          pumpRef.current()
        }
      })()
    }
  }, [book.id, open, textOf])
  useEffect(() => {
    pumpRef.current = pump
  }, [pump])

  /** Ask for a page's lessons (and the next few). Visible pages jump the queue. */
  const want = useCallback(
    (page: number) => {
      const pages = Array.from({ length: AHEAD + 1 }, (_, i) => page + i).filter(
        (p) => p <= open.pageCount && !done.current.has(p),
      )
      queue.current = [...pages, ...queue.current.filter((p) => !pages.includes(p))]
      pump()
    },
    [open.pageCount, pump],
  )

  const retry = useCallback(
    (page: number) => {
      setError(null)
      setStatus((s) => without(s, page))
      want(page)
    },
    [want],
  )

  /** Look again at the pages that `b` says were looked at with older rules. */
  const again = useCallback((b: Pick<Book, 'rules' | 'pages'>) => {
    done.current = new Set(lookedAt(b))
  }, [])

  return { status, error, want, retry, textOf, again }
}
