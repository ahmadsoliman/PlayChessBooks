// SPDX-License-Identifier: GPL-3.0-or-later
// /lesson/:id — loads the lesson from memory or the library, then shows the lesson screen.
// Its own module so the lesson screen, the stores and the chess code load only when needed.
import { lazy, useEffect, useState } from 'react'
import { getResume } from '../lib/resume'
import { decodeShare, SHARED_ID } from '../lib/share'
import { Chess } from 'chess.js'
import { boardOnlyLesson, getLesson } from '../lib/library'
import { GAME_LESSON_PREFIX } from '../content/gameLesson'
import { freeLessonPlace, isFreeLesson, loadFreeLesson } from '../lib/freeLessons'
import { useAuth } from '../lib/auth'
import { isMemoryLesson, memoryLesson, setUnsaved, UNSAVED_ID } from '../lib/unsaved'
import { INITIAL_FEN } from '../lib/position'
import { loadUserMoves } from '../hooks/useSaveUserMoves'
import { useLesson, type Mode } from '../store/lessonStore'
import { usePlay } from '../store/playStore'
import { node } from '../lib/tree'
import { LessonScreen } from './LessonScreen'
import { Link } from './TopBar'

const FreeLessonStop = lazy(() =>
  import('./content/FreeLessonStop').then((m) => ({ default: m.FreeLessonStop })),
)
const ContentRoute = lazy(() =>
  import('./content/ContentRoutes').then((m) => ({ default: m.ContentRoute })),
)

/**
 * /analysis and /play (PRD §25.1): a board on its own, from the starting position or
 * `?fen=`, opened in Explore or Play vs computer. Not saved unless the user saves it.
 */
export function BoardRoute({ mode }: { mode: 'explore' | 'play' }) {
  useState(() => {
    const asked = new URLSearchParams(window.location.search).get('fen')
    let fen = INITIAL_FEN
    try {
      if (asked) fen = new Chess(asked).fen()
    } catch {
      // Not a legal position: start from the beginning.
    }
    setUnsaved(
      boardOnlyLesson(fen, mode === 'play' ? 'Game against the computer' : 'Analysis board'),
    )
  })
  return <LessonRoute id={UNSAVED_ID} mode={mode} />
}

export function LessonRoute({ id, mode: forceMode }: { id: string; mode?: Mode }) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'locked' | 'failed'>(
    'loading',
  )
  // A free book's lesson that needs an account opens as soon as there is one.
  const auth = useAuth().status
  const [tries, setTries] = useState(0)
  const again = state === 'locked' && auth === 'signedIn'
  useEffect(() => {
    let live = true
    void (async () => {
      const free = isFreeLesson(id) ? await loadFreeLesson(id) : null
      if (!live) return
      if (free === 'locked' || free === 'failed') return setState(free)
      const inMemory = free ?? memoryLesson(id)
      // A game we don't have (/games/undefined/play) is in nobody's library either, and the
      // game pages are open to people who aren't signed in and have none.
      const lesson =
        inMemory ??
        (id === SHARED_ID
          ? await decodeShare(window.location.hash.slice(1))
          : isMemoryLesson(id)
            ? null
            : await getLesson(id).catch(() => undefined))
      if (!live) return
      if (!lesson) return setState('missing')
      const params = new URLSearchParams(window.location.search)
      // Without a position in the URL, continue where this lesson was left. Lessons kept in
      // memory (like the public sample) have no saved place, and may be open signed out.
      const resume = params.has('node') || inMemory ? null : await getResume(id).catch(() => null)
      const moves = inMemory ? [] : await loadUserMoves(lesson.id).catch(() => [])
      if (!live) return
      useLesson.getState().load(lesson)
      // Your Explore moves first, so a saved place inside one of your lines is found.
      useLesson.getState().setUserMoves(moves)
      const mode = (params.get('mode') ?? forceMode ?? resume?.mode ?? null) as Mode | null
      if (mode === 'study' || mode === 'explore') useLesson.getState().setMode(mode)
      const nodeId = params.get('node') ?? resume?.nodeId
      if (nodeId) useLesson.getState().goTo(nodeId)
      if (mode === 'play') {
        // From the move in the URL (a loaded PGN opens at its last one), else from the start.
        const { currentId, tree } = useLesson.getState()
        const from = params.has('node') ? node(tree!, currentId) : lesson.root
        usePlay.getState().openSetup(from.fenAfter, from.id)
        useLesson.getState().setMode('play')
      }
      setState('ready')
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, tries, again])
  // The game's own page says that it can't be found and links to the games there are.
  if (state === 'missing' && id.startsWith(GAME_LESSON_PREFIX))
    return <ContentRoute route={{ name: 'game', slug: id.slice(GAME_LESSON_PREFIX.length) }} />
  if (state === 'missing' && isFreeLesson(id))
    return <ContentRoute route={{ name: 'freeBook', slug: freeLessonPlace(id).book }} />
  if (state === 'locked' || state === 'failed')
    return (
      <FreeLessonStop
        id={id}
        why={state}
        onRetry={() => {
          setState('loading')
          setTries((n) => n + 1)
        }}
      />
    )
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
