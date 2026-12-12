// SPDX-License-Identifier: GPL-3.0-or-later
// Keep your Explore moves of a saved lesson in the account settings (PRD §25.4).
import { useEffect } from 'react'
import { cleanMoves, exploreKey, type UserMove } from '../lib/exploreTree'
import { repo } from '../lib/repo'
import { SHARED_ID } from '../lib/share'
import { SAMPLE_ID, UNSAVED_ID } from '../lib/unsaved'
import { useLesson } from '../store/lessonStore'

const SAVE_DELAY_MS = 800

/** Lessons kept only in memory (the sample, unsaved positions, share links) save nothing. */
export const savesMoves = (lessonId: string) =>
  lessonId !== SAMPLE_ID && lessonId !== UNSAVED_ID && lessonId !== SHARED_ID

export async function loadUserMoves(lessonId: string): Promise<UserMove[]> {
  if (!savesMoves(lessonId)) return []
  return cleanMoves(await repo().getSetting<unknown>(exploreKey(lessonId)))
}

export async function saveUserMoves(lessonId: string, moves: UserMove[]): Promise<void> {
  if (!savesMoves(lessonId)) return
  if (moves.length) await repo().putSettings([{ key: exploreKey(lessonId), value: moves }])
  else await repo().deleteSetting(exploreKey(lessonId))
}

/** Saves your moves a moment after they change, and on leaving the lesson. */
export function useSaveUserMoves() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let pending: { id: string; moves: UserMove[] } | null = null
    const flush = () => {
      clearTimeout(timer)
      if (pending) void saveUserMoves(pending.id, pending.moves).catch(() => undefined)
      pending = null
    }
    const unsubscribe = useLesson.subscribe((s, prev) => {
      if (s.userMoves === prev.userMoves || !s.lesson || s.lesson !== prev.lesson) return
      pending = { id: s.lesson.id, moves: s.userMoves }
      clearTimeout(timer)
      timer = setTimeout(flush, SAVE_DELAY_MS)
    })
    return () => {
      unsubscribe()
      flush()
    }
  }, [])
}
