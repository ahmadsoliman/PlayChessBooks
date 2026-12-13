// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef } from 'react'
import { markFinished, markStarted } from '../lib/progress'
import { SHARED_ID } from '../lib/share'
import { SAMPLE_ID, UNSAVED_ID } from '../lib/unsaved'
import { atLessonEnd, guessScore, useLesson } from '../store/lessonStore'

const IN_MEMORY = new Set([SAMPLE_ID, UNSAVED_ID, SHARED_ID])

/**
 * Keep a saved lesson's progress: started at the first move, finished (with the Guess the
 * move score) when Study reaches the end of the main line.
 */
export function useProgress() {
  const lessonId = useLesson((s) => s.lesson?.id)
  const currentId = useLesson((s) => s.currentId)
  const rootId = useLesson((s) => s.tree?.root.id)
  const atEnd = useLesson(atLessonEnd)
  const runEmpty = useLesson((s) => Object.keys(s.guessLog).length === 0)
  const started = useRef<string | null>(null)
  const finished = useRef(false)

  // A restart starts a new run: reaching the end again saves its score.
  useEffect(() => {
    if (runEmpty && !atEnd) finished.current = false
  }, [runEmpty, atEnd])
  useEffect(() => {
    finished.current = false
  }, [lessonId])

  useEffect(() => {
    if (!lessonId || IN_MEMORY.has(lessonId) || !currentId || currentId === rootId) return
    if (started.current === lessonId) return
    started.current = lessonId
    void markStarted(lessonId).catch(() => undefined)
  }, [lessonId, currentId, rootId])

  useEffect(() => {
    if (!atEnd || finished.current || !lessonId || IN_MEMORY.has(lessonId)) return
    finished.current = true
    const s = useLesson.getState()
    const score = s.guess.enabled ? guessScore(s.guessLog) : null
    void markFinished(lessonId, score).catch(() => undefined)
  }, [atEnd, lessonId])
}
