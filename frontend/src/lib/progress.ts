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

async function change(fn: (m: ProgressMap) => void): Promise<ProgressMap> {
  const map = await loadProgress()
  fn(map)
  await repo().putSettings([{ key: KEY, value: map }])
  return map
}

/** The first move made in a lesson marks it started (a finished lesson stays finished). */
export async function markStarted(lessonId: string): Promise<void> {
  const have = (await loadProgress())[lessonId]
  if (have) return
  await change((m) => {
    m[lessonId] ??= { status: 'started', at: new Date().toISOString() }
  })
}

/** The end of the main line was reached; `score` is the Guess the move result, if any. */
export async function markFinished(
  lessonId: string,
  score: { found: number; asked: number } | null,
): Promise<void> {
  await change((m) => {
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

export async function forgetProgress(lessonId: string): Promise<void> {
  const map = await loadProgress()
  if (!(lessonId in map)) return
  await change((m) => {
    delete m[lessonId]
  })
}

const ratio = (s: { found: number; asked: number }) => (s.asked ? s.found / s.asked : 0)

/** Finished lessons out of `ids`, for a group's or book's progress bar. */
export function countFinished(map: ProgressMap, ids: string[]): number {
  return ids.filter((id) => map[id]?.status === 'finished').length
}
