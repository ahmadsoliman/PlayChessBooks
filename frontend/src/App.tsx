// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { AboutScreen } from './components/AboutScreen'
import { BoardScreen } from './components/editor/BoardScreen'
import { ImportScreen } from './components/import/ImportScreen'
import { ReviewScreen } from './components/import/ReviewScreen'
import { BookScreen } from './components/book/BookScreen'
import { LandingScreen } from './components/landing/LandingScreen'
import { LessonScreen } from './components/LessonScreen'
import { LibraryScreen } from './components/library/LibraryScreen'
import { Link } from './components/TopBar'
import { getLesson } from './lib/library'
import { useRoute, type Route } from './lib/router'
import { memoryLesson } from './lib/unsaved'
import { useLesson, type Mode } from './store/lessonStore'
import { usePlay } from './store/playStore'

export default function App() {
  const route = useRoute()
  return (
    <div key={route.name === 'lesson' ? route.id : route.name} className="screen">
      <Screen route={route} />
    </div>
  )
}

function Screen({ route }: { route: Route }) {
  if (route.name === 'import') return <ImportScreen />
  if (route.name === 'review') return <ReviewScreen />
  if (route.name === 'book') return <BookScreen key={route.id ?? ''} id={route.id} />
  if (route.name === 'about') return <AboutScreen />
  if (route.name === 'board') return <BoardScreen />
  if (route.name === 'lesson') return <LessonLoader key={route.id} id={route.id} />
  if (route.name === 'library') return <LibraryScreen />
  return <LandingScreen />
}

function LessonLoader({ id }: { id: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading')
  useEffect(() => {
    let live = true
    void (async () => {
      const lesson = memoryLesson(id) ?? (await getLesson(id).catch(() => undefined))
      if (!live) return
      if (!lesson) return setState('missing')
      const params = new URLSearchParams(window.location.search)
      useLesson.getState().load(lesson, params.get('node') ?? undefined)
      const mode = params.get('mode') as Mode | null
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
        <p className="text-lg">This lesson is not in this browser's library.</p>
        <Link to="/library" className="mt-4 inline-block underline">
          Back to the library
        </Link>
      </div>
    )
  return state === 'ready' ? <LessonScreen /> : null
}
