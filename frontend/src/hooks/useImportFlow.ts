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
import { buildFen, isLegal, type EditorPosition } from '../lib/boardEdit'
import { boardUnreadable, importReducer, START, type ImportPhase } from '../lib/importFlow'
import { bookRef, returnPath, type ImportSource } from '../lib/importSource'
import { recordLesson, savePuzzleSide } from '../lib/books'
import { setPendingPuzzle } from '../lib/puzzleStart'
import { lessonPath } from '../lib/lessonPath'
import { saveLesson } from '../lib/library'
import { openPosition } from '../lib/openPosition'
import { lessonSaved } from '../lib/billing'
import { lessonsAllowed, onNoAccess, openPaywall } from '../lib/paywall'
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
  /** Where Cancel goes back to: the board review, or the choice when there was no board. */
  const lastReview = useRef<ImportPhase | null>(null)
  /** Where the text goes on: the PDF region's other parts, or photos added in the review. */
  const [more, setMore] = useState<Blob[]>(source.continuations ?? [])
  useEffect(() => {
    if (phase.kind === 'review' || phase.kind === 'no-board') lastReview.current = phase
  }, [phase])

  /** The image as it is sent: scaled down once, then reused for every request. */
  const image = useCallback(async () => {
    if (upload.current?.for !== source.image)
      upload.current = { for: source.image, blob: await downscale(source.image) }
    return upload.current.blob
  }, [source])

  const readFirst = useCallback(async () => {
    if (source.noBoard) return dispatch({ type: 'noBoard', move1: source.noBoard.move1 })
    dispatch({ type: 'readBoard' })
    try {
      dispatch({
        type: 'boardRead',
        read: await readBoard(await image()),
        sideHint: source.sideHint,
        side: source.puzzle?.side ?? undefined,
      })
    } catch (e) {
      const error = toError(e)
      // A border in a PDF may hold only text: say so, and let the user go on without a board.
      const mayBeText = source.origin.kind === 'pdf' && !source.positionOnly
      if (mayBeText && error.code === 'BOARD_NOT_FOUND') dispatch({ type: 'noBoard' })
      else if (boardUnreadable(error.code)) dispatch({ type: 'setUp', unread: true })
      else dispatch({ type: 'failed', error })
    }
  }, [image, source])

  useEffect(() => {
    void readFirst()
    return () => abort.current?.abort()
  }, [readFirst])

  /** Read the text from the confirmed position; the lesson opens in Study. Without the plan,
   * only while free lessons are left (else the offer opens, and nothing is read). */
  const readText = async (startFen: string) => {
    if (!lessonsAllowed()) return openPaywall('lesson')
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
        void lessonSaved(lesson.id)
        const origin = source.origin
        if (origin.kind === 'pdf') await recordLesson(origin.bookId, origin.regionId, lesson.id)
        const back = origin.kind === 'pdf' && !source.backToLibrary ? returnPath(origin) : null
        // Moves that could not be read are checked against the page before the lesson.
        if (lesson.reading && lesson.readingNotes.length) {
          setReviewImages(lesson.id, [source.image, ...more])
          navigate(lessonPath(lesson.id, { review: true, back }), true)
        } else navigate(lessonPath(lesson.id, { mode: 'study', back }), true)
        return
      }
      if (job.error?.code === 'NO_ACCESS') onNoAccess(new ApiError('NO_ACCESS', ''), 'lesson')
      dispatch({
        type: 'failed',
        error: job.error ?? { code: 'UNKNOWN', message: 'Something went wrong.', detail: {} },
        startFen: job.partial?.startFen,
      })
    } catch (e) {
      if (ctrl.signal.aborted) return
      // The free lessons ran out since the access was read (another tab or device).
      if (onNoAccess(e, 'lesson') && !(e instanceof ApiError))
        return dispatch({
          type: 'failed',
          error: { code: 'NO_ACCESS', message: (e as Error).message, detail: {} },
          startFen,
        })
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

  /** Open the checked position as the puzzle. Who moves is kept for the book's next puzzles
   * that don't say. */
  const openPuzzle = useCallback(
    (fen: string) => {
      const puzzle = source.puzzle
      if (!puzzle) return
      const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w'
      if (!puzzle.side) void savePuzzleSide(puzzle.bookId, turn).catch(() => {})
      setPendingPuzzle({ ...puzzle, fen, recheck: false, side: puzzle.side ?? turn })
      navigate('/puzzle', true)
    },
    [source],
  )

  // A puzzle whose board was read without doubt, and whose page says who moves, opens at once.
  const opened = useRef(false)
  useEffect(() => {
    const p = source.puzzle
    if (!p || p.recheck || opened.current || phase.kind !== 'review' || !phase.read) return
    if (phase.unsure.length || !phase.sideKnown || !isLegal(phase.position)) return
    opened.current = true
    openPuzzle(buildFen(phase.position))
  }, [phase, source, openPuzzle])

  /** Stop reading the text and go back to the board as it was confirmed (or to the choice). */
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
    openPuzzle,
    cancel,
    more,
    setMore,
    setUp: () => dispatch({ type: 'setUp' }),
    edit: (position: EditorPosition) => dispatch({ type: 'edit', position }),
  }
}
