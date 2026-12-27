// SPDX-License-Identifier: GPL-3.0-or-later
// /shared-group#… : a group of lessons someone shared as one link (moves only). Each opens like
// a shared lesson; "Save all" copies them into a new group in the library.
import { useEffect, useState } from 'react'
import { createGroup, saveLesson } from '../../lib/library'
import { currentAccess, lessonSaved, startWords } from '../../lib/billing'
import { currentLocks, onNoAccess } from '../../lib/paywall'
import { navigate } from '../../lib/router'
import { decodeCollection, encodeShare, SHARED_ID, type Collection } from '../../lib/share'
import { MiniBoard } from '../MiniBoard'
import { Link, TopBar } from '../TopBar'

export function SharedGroupScreen() {
  const [data, setData] = useState<Collection | null | 'loading'>('loading')
  const [links, setLinks] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void decodeCollection(window.location.hash.slice(1)).then(async (c) => {
      setData(c)
      if (c)
        setLinks(
          await Promise.all(
            c.lessons.map(async (l) => `/lesson/${SHARED_ID}#${await encodeShare(l)}`),
          ),
        )
    })
  }, [])

  const saveAll = async (c: Collection) => {
    // Without the plan each saved lesson uses a free one: all of them must fit.
    const left = currentLocks().freeLeft
    if (left !== null && left < c.lessons.length)
      return setError(
        left > 0
          ? `Saving these uses a free lesson each, and you have ${left} left. Open each one here to study it, or ${startWords(currentAccess())} to save them all.`
          : `You’ve used your free lessons. Open each one here to study it, or ${startWords(currentAccess())} to save them all.`,
      )
    setSaving(true)
    setError(null)
    try {
      const group = await createGroup(c.name)
      for (const l of c.lessons)
        await saveLesson({
          ...l,
          id: crypto.randomUUID(),
          groupId: group.id,
          createdAt: new Date().toISOString(),
        })
      void lessonSaved('')
      navigate('/library')
    } catch (e) {
      onNoAccess(e, 'lesson')
      setError('The lessons could not be saved. Please try again.')
      setSaving(false)
    }
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-5">
        {data === 'loading' ? null : !data || !data.lessons.length ? (
          <div className="mt-8 text-center">
            <p className="text-lg">This share link is broken or incomplete.</p>
            <Link to="/library" className="mt-4 inline-block underline">
              Back to the library
            </Link>
          </div>
        ) : (
          <>
            <p className="text-sm font-semibold tracking-wide text-ink-faint uppercase">
              Shared lessons · moves only
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <h1 className="mr-auto font-book text-3xl font-semibold tracking-tight">
                {data.name}
              </h1>
              <button
                disabled={saving}
                onClick={() => void saveAll(data)}
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                {saving ? 'Saving…' : `Save all ${data.lessons.length} to my library`}
              </button>
            </div>
            <p className="mt-2 text-sm text-ink-soft">
              The moves and variations of each lesson, without the book’s text.
            </p>
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-800">
                {error}
              </p>
            )}
            <ul
              className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              aria-label="Lessons"
            >
              {data.lessons.map((l, i) => (
                <li
                  key={l.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface p-1.5"
                >
                  <Link to={links[i] ?? '#'} className="block overflow-hidden rounded-lg">
                    <MiniBoard fen={l.startFen} />
                  </Link>
                  <Link
                    to={links[i] ?? '#'}
                    className="px-1.5 pt-2 pb-1 font-book text-sm leading-snug font-semibold hover:underline"
                  >
                    {l.title}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  )
}
