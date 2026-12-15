// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  ApiError,
  downscale,
  extractAndWait,
  readBoard,
  startExtract,
  type JobError,
} from '../lib/api'
import type { EditorPosition } from '../lib/boardEdit'
import { importReducer, START, type ImportPhase } from '../lib/importFlow'
import { bookRef, returnPath, type ImportSource } from '../lib/importSource'
import { recordLesson } from '../lib/books'
import { saveLesson } from '../lib/library'
import { openPosition } from '../lib/openPosition'
import { navigate } from '../lib/router'
import { setReviewImages } from '../lib/reviewImages'

const toError = (e: unknown): JobError => {
  const err = e instanceof ApiError ? e : new ApiError('NETWORK', 'Could not reach the server.')
  return { code: err.code, message: err.message, detail: {} }
}

/** Runs the import flow on one source; the board is read as soon as it mounts. */
export function useImportFlow(source: ImportSource) {
  const [phase, dispatch] = useReducer(importReducer, START)
  const abort = useRef<AbortController | null>(null)
  const upload = useRef<{ for: Blob; blob: Blob } | null>(null)
  const lastReview = useRef<ImportPhase | null>(null)
  /** Where the text goes on: the PDF region's other parts, or photos added in the review. */
  const [more, setMore] = useState<Blob[]>(source.continuations ?? [])
  useEffect(() => {
    if (phase.kind === 'review') lastReview.current = phase
  }, [phase])

  /** The image as it is sent: scaled down once, then reused for every request. */
  const image = useCallback(async () => {
    if (upload.current?.for !== source.image)
      upload.current = { for: source.image, blob: await downscale(source.image) }
    return upload.current.blob
  }, [source])

  const readFirst = useCallback(async () => {
    dispatch({ type: 'readBoard' })
    try {
      dispatch({
        type: 'boardRead',
        read: await readBoard(await image()),
        sideHint: source.sideHint,
      })
    } catch (e) {
      dispatch({ type: 'failed', error: toError(e) })
    }
  }, [image, source.sideHint])

  useEffect(() => {
    void readFirst()
    return () => abort.current?.abort()
  }, [readFirst])

  /** Read the text from the confirmed position; the lesson opens in Study. */
  const readText = async (startFen: string) => {
    const ctrl = new AbortController()
    abort.current = ctrl
    dispatch({ type: 'readText' })
    try {
      const continuations = await Promise.all(more.map(downscale))
      const page = await image()
      const job = await extractAndWait(
        () => startExtract(page, 'figurine-wb', startFen, source.textLayer, continuations),
        (j) => !ctrl.signal.aborted && dispatch({ type: 'step', step: j.step ?? null }),
        ctrl.signal,
      )
      if (job.status === 'done' && job.lesson) {
        const lesson = await saveLesson({
          ...job.lesson,
          groupId: source.groupId,
          source: { ...job.lesson.source, book: bookRef(source.origin) },
        })
        const origin = source.origin
        if (origin.kind === 'pdf') await recordLesson(origin.bookId, origin.regionId, lesson.id)
        // Moves that could not be read are checked against the page before the lesson.
        if (lesson.reading && lesson.readingNotes.length) {
          setReviewImages(lesson.id, [source.image, ...more])
          navigate(`/lesson/${lesson.id}/review`, true)
        } else navigate(`/lesson/${lesson.id}?mode=study`, true)
        return
      }
      dispatch({
        type: 'failed',
        error: job.error ?? { code: 'UNKNOWN', message: 'Something went wrong.', detail: {} },
        startFen: job.partial?.startFen,
      })
    } catch (e) {
      if (ctrl.signal.aborted) return
      dispatch({ type: 'failed', error: toError(e), startFen })
    }
  }

  /** Open the position alone (not saved), with a way back to where the import started. */
  const openBoard = (fen: string, mode: 'explore' | 'play') =>
    openPosition(fen, mode, {
      title:
        source.origin.kind === 'pdf'
          ? `${source.origin.title}, page ${source.origin.page}`
          : undefined,
      backTo: source.origin.kind === 'pdf' ? returnPath(source.origin) : undefined,
    })

  /** Stop reading the text and go back to the board as it was confirmed. */
  const cancel = () => {
    abort.current?.abort()
    if (lastReview.current) dispatch({ type: 'restore', phase: lastReview.current })
    else void readFirst()
  }

  return {
    phase,
    readBoard: readFirst,
    readText,
    openBoard,
    cancel,
    more,
    setMore,
    edit: (position: EditorPosition) => dispatch({ type: 'edit', position }),
  }
}
