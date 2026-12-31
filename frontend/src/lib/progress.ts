// SPDX-License-Identifier: GPL-3.0-or-later
// How far the user got in each lesson: started, finished, and the Guess the move score.
// One setting holds every lesson's progress, so the library reads it in one call.
import { repo } from './repo'

export interface LessonProgress {
  status: 'started' | 'finished'
  /** The best Guess the move score of a finished run, when guessing was on. */
  best?: { found: number; asked: number }
  /** The score of the last finished run. */
  last?: { found: number; asked: number }
  at: string
}

export type ProgressMap = Record<string, LessonProgress>

const KEY = 'progress'

export async function loadProgress(): Promise<ProgressMap> {
  const v = await repo().getSetting<unknown>(KEY)
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as ProgressMap) : {}
}

// Changes run one after another: two at once (started, then finished right away) would
// each read the old map, and the later write would undo the other.
let queue: Promise<unknown> = Promise.resolve()

/** `fn` returns false when it changed nothing, and then nothing is written. */
function change(fn: (m: ProgressMap) => void | false): Promise<ProgressMap> {
  const next = queue.then(async () => {
    const map = await loadProgress()
    if (fn(map) === false) return map
    await repo().putSettings([{ key: KEY, value: map }])
    return map
  })
  queue = next.catch(() => undefined)
  return next
}

/** The first move made in a lesson marks it started (a finished lesson stays finished). */
export async function markStarted(lessonId: string): Promise<void> {
  await change((m) => {
    if (m[lessonId]) return false
    m[lessonId] = { status: 'started', at: new Date().toISOString() }
  })
}

/** The end of the main line was reached; `score` is the Guess the move result, if any.
 * Answers every lesson's progress after the change. */
export async function markFinished(
  lessonId: string,
  score: { found: number; asked: number } | null,
): Promise<ProgressMap> {
  return change((m) => {
    const old = m[lessonId]
    const scored = score && score.asked > 0 ? score : null
    const best = scored && (!old?.best || ratio(scored) >= ratio(old.best)) ? scored : old?.best
    m[lessonId] = {
      status: 'finished',
      ...(best ? { best } : {}),
      ...(scored ? { last: scored } : old?.last ? { last: old.last } : {}),
      at: new Date().toISOString(),
    }
  })
}

/** "Mark as not done" in the library: back to started, with the scores kept. */
export async function markNotDone(lessonId: string): Promise<void> {
  await change((m) => {
    if (!isDone(m, lessonId)) return false
    m[lessonId] = { ...m[lessonId], status: 'started', at: new Date().toISOString() }
  })
}

export async function forgetProgress(lessonId: string): Promise<void> {
  await change((m) => {
    if (!(lessonId in m)) return false
    delete m[lessonId]
  })
}

const ratio = (s: { found: number; asked: number }) => (s.asked ? s.found / s.asked : 0)

export const isDone = (map: ProgressMap, id: string) => map[id]?.status === 'finished'

/** Finished lessons out of `ids`, for a group's or book's progress bar. */
export function countFinished(map: ProgressMap, ids: string[]): number {
  return ids.filter((id) => isDone(map, id)).length
}
