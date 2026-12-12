// SPDX-License-Identifier: GPL-3.0-or-later
// /lesson/:id — loads the lesson from memory or the library, then shows the lesson screen.
// Its own module so the lesson screen, the stores and the chess code load only when needed.
import { useEffect, useState } from 'react'
import { getLesson } from '../lib/library'
import { getResume } from '../lib/resume'
import { decodeShare, SHARED_ID } from '../lib/share'
import { memoryLesson } from '../lib/unsaved'
import { useLesson, type Mode } from '../store/lessonStore'
import { usePlay } from '../store/playStore'
import { LessonScreen } from './LessonScreen'
import { Link } from './TopBar'

export function LessonRoute({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading')
  useEffect(() => {
    let live = true
    void (async () => {
      const inMemory = memoryLesson(id)
      const lesson =
        inMemory ??
        (id === SHARED_ID
          ? await decodeShare(window.location.hash.slice(1))
          : await getLesson(id).catch(() => undefined))
      if (!live) return
      if (!lesson) return setState('missing')
      const params = new URLSearchParams(window.location.search)
      // Without a position in the URL, continue where this lesson was left. Lessons kept in
      // memory (like the public sample) have no saved place, and may be open signed out.
      const resume = params.has('node') || inMemory ? null : await getResume(id).catch(() => null)
      if (!live) return
      useLesson.getState().load(lesson, params.get('node') ?? resume?.nodeId)
      const mode = (params.get('mode') ?? resume?.mode ?? null) as Mode | null
      if (mode === 'study' || mode === 'explore') useLesson.getState().setMode(mode)
      if (mode === 'play') {
        usePlay.getState().openSetup(lesson.startFen, null)
        useLesson.getState().setMode('play')
      }
      setState('ready')
    })()
    return () => {
      live = false
    }
  }, [id])
  if (state === 'missing')
    return (
      <div className="min-h-dvh bg-canvas p-8 text-center text-ink">
        <p className="text-lg">
          {id === SHARED_ID
            ? 'This share link is broken or incomplete.'
            : 'This lesson is not in your library.'}
        </p>
        <Link to="/library" className="mt-4 inline-block underline">
          Back to the library
        </Link>
      </div>
    )
  return state === 'ready' ? <LessonScreen /> : null
}
