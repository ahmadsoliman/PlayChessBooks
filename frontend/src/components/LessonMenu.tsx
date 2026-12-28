// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react'
import { useMenuClose } from '../hooks/useMenuClose'
import { saveUserMoves } from '../hooks/useSaveUserMoves'
import { useAuth } from '../lib/auth'
import { copyText } from '../lib/clipboard'
import { keepInView } from '../lib/keepInView'
import { saveLesson } from '../lib/library'
import { lessonToPgn } from '../lib/pgn'
import { lichessUrl } from '../lib/export'
import { lessonSaved } from '../lib/billing'
import { lessonBack, lessonPath } from '../lib/lessonPath'
import { onNoAccess, openPaywall, useLocks } from '../lib/paywall'
import { navigate } from '../lib/router'
import { shareUrl } from '../lib/share'
import { isMemoryLesson } from '../lib/unsaved'
import { currentFen, useLesson } from '../store/lessonStore'

/** Library link, Copy PGN, and "Save to library" for lessons opened from memory. */
export function LessonMenu() {
  const lesson = useLesson((s) => s.lesson)!
  const menu = useRef<HTMLDetailsElement>(null)
  useMenuClose(menu)
  const [copied, setCopied] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  // Made ahead of the click: Safari only lets a page copy right after the tap.
  const [link, setLink] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void shareUrl(lesson).then((url) => live && setLink(url))
    return () => {
      live = false
    }
  }, [lesson])
  const signedIn = useAuth().status === 'signedIn'
  const locks = useLocks()
  const inMemory = isMemoryLesson(lesson.id)
  return (
    <details
      ref={menu}
      className="relative text-sm"
      onToggle={(e) => {
        const d = e.currentTarget
        if (d.open) keepInView(d.querySelector<HTMLElement>('[data-menu]'))
      }}
    >
      <summary
        aria-label="Lesson menu"
        data-tour="lesson-menu"
        className="flex h-10 w-10 cursor-pointer list-none sm:h-9 sm:w-9 items-center justify-center rounded-full text-lg leading-none text-ink-soft hover:bg-hover hover:text-ink"
      >
        ⋯
      </summary>
      <div
        data-menu
        className="absolute right-0 z-40 mt-1 flex w-56 flex-col items-stretch rounded-xl border border-line bg-surface p-1.5 shadow-float"
      >
        <button
          className="rounded-lg px-2.5 py-2 text-left hover:bg-hover"
          onClick={async () => {
            // With your Explore moves as variations, when they are on the board's tree.
            const root = useLesson.getState().tree?.root ?? lesson.root
            setCopied(await copyText(lessonToPgn({ ...lesson, root })))
          }}
        >
          {copied ? 'PGN copied' : 'Copy PGN'}
        </button>
        <button
          className="flex flex-col rounded-lg px-2.5 py-2 text-left leading-tight hover:bg-hover"
          disabled={!link}
          onClick={async () => link && setLinkCopied(await copyText(link))}
        >
          {linkCopied ? 'Link copied' : 'Copy share link'}
          <span className="text-xs text-ink-faint">Moves only, without the author's text</span>
        </button>
        <a
          className="flex flex-col rounded-lg px-2.5 py-2 text-left leading-tight hover:bg-hover"
          href={lichessUrl({ ...lesson, root: useLesson.getState().tree?.root ?? lesson.root })}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open in Lichess
          <span className="text-xs text-ink-faint">Its analysis board, moves only</span>
        </a>
        <button
          className="flex flex-col rounded-lg px-2.5 py-2 text-left leading-tight hover:bg-hover"
          onClick={() =>
            navigate(`/board?fen=${encodeURIComponent(currentFen(useLesson.getState()))}`)
          }
        >
          Edit this position
          <span className="text-xs text-ink-faint">or upload a board image</span>
        </button>
        {inMemory && (
          <button
            className="rounded-lg px-2.5 py-2 text-left hover:bg-hover"
            onClick={async () => {
              // The public sample can be open signed out: saving needs an account.
              if (!signedIn) return navigate('/signup')
              // Without the plan a saved copy is a new lesson: it uses a free one.
              if (locks.lessons) return openPaywall('lesson')
              let saved
              try {
                saved = await saveLesson({ ...lesson, id: crypto.randomUUID() })
              } catch (e) {
                if (onNoAccess(e, 'lesson')) return
                throw e
              }
              void lessonSaved(saved.id)
              // Your Explore moves come along.
              await saveUserMoves(saved.id, useLesson.getState().userMoves).catch(() => undefined)
              navigate(lessonPath(saved.id, { back: lessonBack() }), true)
            }}
          >
            {!signedIn
              ? 'Sign up to save it'
              : locks.freeLeft !== null && locks.freeLeft > 0
                ? 'Save to library (uses a free lesson)'
                : 'Save to library'}
          </button>
        )}
      </div>
    </details>
  )
}
