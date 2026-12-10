// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense } from 'react'
import { LandingScreen } from './components/landing/LandingScreen'
import { useRoute, type Route } from './lib/router'

// Each screen is its own chunk, so the landing page doesn't load the editor, the lesson
// screen or the library code.
const AboutScreen = lazy(() =>
  import('./components/AboutScreen').then((m) => ({ default: m.AboutScreen })),
)
const BoardScreen = lazy(() =>
  import('./components/editor/BoardScreen').then((m) => ({ default: m.BoardScreen })),
)
const ImportScreen = lazy(() =>
  import('./components/import/ImportScreen').then((m) => ({ default: m.ImportScreen })),
)
const ReviewScreen = lazy(() =>
  import('./components/import/ReviewScreen').then((m) => ({ default: m.ReviewScreen })),
)
const BookScreen = lazy(() =>
  import('./components/book/BookScreen').then((m) => ({ default: m.BookScreen })),
)
const LessonRoute = lazy(() =>
  import('./components/LessonRoute').then((m) => ({ default: m.LessonRoute })),
)
const LibraryScreen = lazy(() =>
  import('./components/library/LibraryScreen').then((m) => ({ default: m.LibraryScreen })),
)

export default function App() {
  const route = useRoute()
  return (
    <div key={route.name === 'lesson' ? route.id : route.name} className="screen">
      <Suspense fallback={<div className="min-h-dvh bg-canvas" />}>
        <Screen route={route} />
      </Suspense>
    </div>
  )
}

function Screen({ route }: { route: Route }) {
  if (route.name === 'import') return <ImportScreen />
  if (route.name === 'review') return <ReviewScreen />
  if (route.name === 'book') return <BookScreen key={route.id ?? ''} id={route.id} />
  if (route.name === 'about') return <AboutScreen />
  if (route.name === 'board') return <BoardScreen />
  if (route.name === 'lesson') return <LessonRoute key={route.id} id={route.id} />
  if (route.name === 'library') return <LibraryScreen />
  return <LandingScreen />
}
