// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef } from 'react'
import { isDone, markFinished, markStarted, type ProgressMap } from '../lib/progress'
import { getAuth } from '../lib/auth'
import { freeLessonId, freeLessonPlace, isFreeLesson } from '../lib/freeLessons'
import { listLessons } from '../lib/library'
import { recordLessonEnd, recordRetryDone } from '../lib/study'
import { isMemoryLesson, UNSAVED_ID } from '../lib/unsaved'
import { atLessonEnd, guessScore, useLesson } from '../store/lessonStore'
import { useStudy } from '../store/studyStore'
import type { Lesson } from '../types/lesson'

/** Saved lessons, and the free books' ones for a signed-in reader. */
const keepsProgress = (id: string) =>
  !isMemoryLesson(id) || (isFreeLesson(id) && getAuth().status === 'signedIn')

/** An unsaved board is no lesson to count; everything else played through is study. */
const countsAsStudy = (id: string) => id !== UNSAVED_ID

/** Badges that finishing this lesson gives: its group, or its free book's chapter or the
 * whole book, now all done (at least two lessons each). */
async function finishedWholes(lesson: Lesson, map: ProgressMap): Promise<string[]> {
  if (isFreeLesson(lesson.id)) {
    const { book: slug, lesson: slugOfLesson } = freeLessonPlace(lesson.id)
    const { freeBookBySlug, freeBookLessons } = await import('../content/freeBooks')
    const book = freeBookBySlug(slug)
    if (!book) return []
    const done = (ls: { slug: string }[]) =>
      ls.length > 1 && ls.every((l) => isDone(map, freeLessonId(slug, l.slug)))
    const chapter = book.chapters.find((c) =>
      c.sections.some((s) => s.lessons.some((l) => l.slug === slugOfLesson)),
    )
    const given: string[] = []
    if (chapter && done(chapter.sections.flatMap((s) => s.lessons))) given.push('chapter')
    if (done(freeBookLessons(book))) given.push('free-book')
    return given
  }
  if (!lesson.groupId) return []
  const group = (await listLessons()).filter((l) => l.groupId === lesson.groupId)
  return group.length > 1 && group.every((l) => isDone(map, l.id)) ? ['chapter'] : []
}

/**
 * Keep a saved lesson's progress: started at the first move, finished (with the Guess the
 * move score) when Study reaches the end of the main line. Every lesson played through, saved
 * or not, also goes into the study record (streak, daily goal, badges; lib/study.ts), as does
 * each round of Retry mistakes played to its end.
 */
export function useProgress() {
  const lessonId = useLesson((s) => s.lesson?.id)
  const currentId = useLesson((s) => s.currentId)
  const rootId = useLesson((s) => s.tree?.root.id)
  const atEnd = useLesson(atLessonEnd)
  const runEmpty = useLesson((s) => Object.keys(s.guessLog).length === 0)
  const retryRounds = useLesson((s) => s.retryRounds)
  const started = useRef<string | null>(null)
  const finished = useRef(false)
  const rounds = useRef(retryRounds)

  // A restart starts a new run: reaching the end again saves its score.
  useEffect(() => {
    if (runEmpty && !atEnd) finished.current = false
  }, [runEmpty, atEnd])
  useEffect(() => {
    finished.current = false
  }, [lessonId])

  useEffect(() => {
    if (!lessonId || !keepsProgress(lessonId) || !currentId || currentId === rootId) return
    if (started.current === lessonId) return
    started.current = lessonId
    void markStarted(lessonId).catch(() => undefined)
  }, [lessonId, currentId, rootId])

  useEffect(() => {
    if (!atEnd || finished.current || !lessonId) return
    finished.current = true
    const s = useLesson.getState()
    const lesson = s.lesson!
    const score = s.guess.enabled ? guessScore(s.guessLog) : null
    const scored = score && score.asked > 0 ? { found: score.found, asked: score.asked } : null
    const kept = keepsProgress(lessonId)
      ? markFinished(lessonId, score)
          .then((map) => finishedWholes(lesson, map))
          .catch(() => [] as string[])
      : Promise.resolve([] as string[])
    if (!countsAsStudy(lessonId)) return
    void kept
      .then((given) => recordLessonEnd({ lessonId, score: scored, given }))
      .then((ids) => useStudy.getState().addFresh(lessonId, ids))
      .catch(() => undefined)
  }, [atEnd, lessonId])

  useEffect(() => {
    if (retryRounds === rounds.current) return
    rounds.current = retryRounds
    if (!lessonId || !countsAsStudy(lessonId)) return
    void recordRetryDone()
      .then((ids) => useStudy.getState().addFresh(lessonId, ids))
      .catch(() => undefined)
  }, [retryRounds, lessonId])
}
