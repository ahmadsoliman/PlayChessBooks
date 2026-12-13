// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import { saveUserMoves } from '../hooks/useSaveUserMoves'
import { useAuth } from '../lib/auth'
import { copyText } from '../lib/clipboard'
import { saveLesson } from '../lib/library'
import { lessonToPgn } from '../lib/pgn'
import { navigate } from '../lib/router'
import { SHARED_ID, shareUrl } from '../lib/share'
import { SAMPLE_ID, UNSAVED_ID } from '../lib/unsaved'
import { currentFen, useLesson } from '../store/lessonStore'
import { useShortcutsSheet } from '../store/shortcutsSheet'

/** Library link, Copy PGN, and "Save to library" for lessons opened from memory. */
export function LessonMenu() {
  const lesson = useLesson((s) => s.lesson)!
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
  const inMemory = lesson.id === SAMPLE_ID || lesson.id === UNSAVED_ID || lesson.id === SHARED_ID
  return (
    <details className="relative text-sm">
      <summary
        aria-label="Lesson menu"
        className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-lg leading-none text-ink-soft hover:bg-hover hover:text-ink"
      >
        ⋯
      </summary>
      <div className="absolute right-0 z-40 mt-1 flex w-56 flex-col items-stretch rounded-xl border border-line bg-surface p-1.5 shadow-float">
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
        <button
          className="flex flex-col rounded-lg px-2.5 py-2 text-left leading-tight hover:bg-hover"
          onClick={() =>
            navigate(`/board?fen=${encodeURIComponent(currentFen(useLesson.getState()))}`)
          }
        >
          Edit this position
          <span className="text-xs text-ink-faint">or upload a board image</span>
        </button>
        <button
          className="flex flex-col rounded-lg px-2.5 py-2 text-left leading-tight hover:bg-hover"
          onClick={(e) => {
            e.currentTarget.closest('details')?.removeAttribute('open')
            useShortcutsSheet.getState().setOpen(true)
          }}
        >
          Shortcuts and sound
          <span className="text-xs text-ink-faint">Press ? on a keyboard</span>
        </button>
        {inMemory && (
          <button
            className="rounded-lg px-2.5 py-2 text-left hover:bg-hover"
            onClick={async () => {
              // The public sample can be open signed out: saving needs an account.
              if (!signedIn) return navigate('/signup')
              const saved = await saveLesson({ ...lesson, id: crypto.randomUUID() })
              // Your Explore moves come along.
              await saveUserMoves(saved.id, useLesson.getState().userMoves).catch(() => undefined)
              navigate(`/lesson/${saved.id}`, true)
            }}
          >
            {signedIn ? 'Save to library' : 'Sign up to save it'}
          </button>
        )}
      </div>
    </details>
  )
}
