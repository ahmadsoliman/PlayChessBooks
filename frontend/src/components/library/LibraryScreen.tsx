// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInstallPrompt } from '../../hooks/useInstallPrompt'
import { download } from '../../lib/clipboard'
import {
  createGroup,
  deleteGroup,
  exportAll,
  importAll,
  lessonMatches,
  listGroups,
  listLessons,
  moveLesson,
  renameGroup,
} from '../../lib/library'
import { lastLessonId } from '../../lib/resume'
import { localLibrary, moveLocalLibrary, type LocalLibrary } from '../../lib/localMove'
import { repo } from '../../lib/repo'
import { isIosBrowserTab, keepStorage } from '../../lib/storage'
import { SAMPLE_ID } from '../../lib/unsaved'
import { listBooks, type Book } from '../../lib/books'
import { bookPath } from '../../lib/importSource'
import type { Group, Lesson } from '../../types/lesson'
import { Link, TopBar } from '../TopBar'
import { LessonCard } from './LessonCard'

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover'

export function LibraryScreen() {
  const [lessons, setLessons] = useState<Lesson[] | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [books, setBooks] = useState<Book[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const install = useInstallPrompt()
  const backupInput = useRef<HTMLInputElement>(null)
  const [kept, setKept] = useState(true)
  const inBrowser = repo().kind === 'local'
  useEffect(() => {
    if (inBrowser) void keepStorage().then(setKept)
  }, [inBrowser])
  // A library saved in this browser before accounts: offer to move it into the account.
  const [local, setLocal] = useState<LocalLibrary | null>(null)
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    if (!inBrowser)
      void localLibrary()
        .then(setLocal)
        .catch(() => setLocal(null))
  }, [inBrowser])
  const [query, setQuery] = useState('')
  const [lastId, setLastId] = useState<string | null>(null)
  useEffect(() => {
    void lastLessonId().then(setLastId)
  }, [])

  const refresh = useCallback(async () => {
    const [l, g] = await Promise.all([listLessons(), listGroups()])
    setLessons(l)
    setGroups(g)
  }, [])
  useEffect(() => {
    void Promise.all([listLessons(), listGroups(), listBooks()]).then(([l, g, b]) => {
      setLessons(l)
      setGroups(g)
      setBooks(b)
    })
  }, [])

  const addGroup = async (name: string) => {
    if (!name.trim()) return
    await createGroup(name)
    await refresh()
  }

  const onBackup = async () => {
    const data = await exportAll()
    download(`playchessbooks-${data.exportedAt.slice(0, 10)}.json`, JSON.stringify(data))
  }

  const onRestore = async (file: File | undefined) => {
    if (!file) return
    try {
      const r = await importAll(JSON.parse(await file.text()))
      setMessage(`Imported ${r.lessons} lessons and ${r.groups} groups.`)
      await refresh()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not import that file.')
    }
  }

  const onMoveLocal = async () => {
    setMoving(true)
    try {
      const r = await moveLocalLibrary(repo())
      setLocal(null)
      setMessage(
        `Moved ${r.lessons} lessons and ${r.books} books into your account.` +
          (r.pdfsLeftOut
            ? ` ${r.pdfsLeftOut} kept PDF${r.pdfsLeftOut > 1 ? 's were' : ' was'} over 50 MB and stayed out; open ${r.pdfsLeftOut > 1 ? 'them' : 'it'} again from your computer.`
            : ''),
      )
      setBooks(await listBooks())
      await refresh()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not move the lessons. Please try again.')
    } finally {
      setMoving(false)
    }
  }

  const shown = (lessons ?? []).filter((l) => lessonMatches(l, groups, query))
  const sections: { group: Group | null; items: Lesson[] }[] = [
    ...groups.map((g) => ({ group: g, items: shown.filter((l) => l.groupId === g.id) })),
    { group: null, items: shown.filter((l) => !groups.some((g) => g.id === l.groupId)) },
  ]
  const last = lessons?.find((l) => l.id === lastId)

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar>
        {install && (
          <button
            onClick={install}
            className="rounded-full px-3 py-2 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
          >
            Install app
          </button>
        )}
      </TopBar>
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-5">
        {local && (
          <div
            role="note"
            data-testid="local-library"
            className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm"
          >
            <p className="mr-auto text-ink-soft">
              This browser still has {local.lessons} lesson{local.lessons === 1 ? '' : 's'}
              {local.books ? ` and ${local.books} book${local.books === 1 ? '' : 's'}` : ''} saved
              before accounts. Move them into your account to keep them on every device.
            </p>
            <button
              type="button"
              disabled={moving}
              onClick={() => void onMoveLocal()}
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
            >
              {moving ? 'Moving…' : 'Move to my account'}
            </button>
          </div>
        )}
        {inBrowser && !kept && isIosBrowserTab() && lessons && lessons.length > 0 && (
          <p
            role="note"
            data-testid="storage-hint"
            className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft"
          >
            Safari may delete lessons from a site you haven't opened for 7 days. To keep them, add
            this app to your Home Screen (Share, then Add to Home Screen), or export a backup below.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto w-full font-book text-3xl font-semibold tracking-tight sm:w-auto">
            Your lessons
          </h1>
          <Link
            to="/import"
            className="rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover"
          >
            + Import a page
          </Link>
          <Link to="/book" className={BUTTON}>
            Open a PDF book
          </Link>
          <Link
            to="/board"
            className={`${BUTTON} flex flex-col items-start !py-1 leading-tight !rounded-2xl`}
          >
            Set up a position
            <span className="text-xs text-ink-faint">or upload a board image</span>
          </Link>
          <NewGroup onCreate={addGroup} />
        </div>

        {lessons && lessons.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lessons, players, books"
              aria-label="Search lessons"
              className="w-full max-w-sm rounded-full border border-line bg-surface px-4 py-2 text-sm placeholder:text-ink-faint"
            />
            {last && !query && (
              <Link
                to={`/lesson/${encodeURIComponent(last.id)}`}
                className="flex min-w-0 items-baseline gap-1.5 rounded-full px-3 py-2 text-sm hover:bg-hover"
              >
                <span className="shrink-0 text-ink-soft">Continue:</span>
                <span className="truncate font-medium">{last.title}</span>
              </Link>
            )}
          </div>
        )}

        {message && (
          <p role="status" className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900">
            {message}
          </p>
        )}

        {lessons?.length === 0 && (
          <div className="mt-8 rounded-2xl border-2 border-dashed border-line bg-surface p-10 text-center">
            <p className="font-book text-xl font-semibold">No lessons yet</p>
            <p className="mt-1 text-ink-soft">
              Take a photo of a chess book page with one diagram and turn it into a lesson.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <Link to="/import" className={BUTTON}>
                Import a page
              </Link>
              <Link to="/book" className={BUTTON}>
                Open a PDF book
              </Link>
              <Link to={`/lesson/${SAMPLE_ID}`} className={BUTTON}>
                Try the sample lesson
              </Link>
            </div>
          </div>
        )}

        {query && shown.length === 0 && (
          <p className="mt-6 text-ink-soft">No lessons match “{query}”.</p>
        )}

        {sections.map(({ group, items }) =>
          (group && !query) || items.length ? (
            <GroupSection
              key={group?.id ?? 'ungrouped'}
              group={group}
              book={books.find((b) => b.groupId === group?.id)}
              lessons={items}
              groups={groups}
              onChange={refresh}
            />
          ) : null,
        )}

        <footer className="mt-10 border-t border-line pt-4 text-sm text-ink-soft">
          <p>
            {inBrowser
              ? "Lessons are stored only in this browser. Clearing the site's data deletes them, so keep a backup."
              : 'Your lessons are saved in your account. You can also keep a backup file.'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={BUTTON} onClick={onBackup}>
              Export backup
            </button>
            <button className={BUTTON} onClick={() => backupInput.current?.click()}>
              Import backup
            </button>
            <input
              ref={backupInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="Backup file"
              onChange={(e) => void onRestore(e.target.files?.[0])}
            />
            {lessons && lessons.length > 0 && (
              <Link to={`/lesson/${SAMPLE_ID}`} className={BUTTON}>
                Open the sample lesson
              </Link>
            )}
          </div>
        </footer>
      </main>
    </div>
  )
}

function NewGroup({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  if (!open)
    return (
      <button className={BUTTON} onClick={() => setOpen(true)}>
        New group
      </button>
    )
  return (
    <form
      className="flex gap-1"
      onSubmit={async (e) => {
        e.preventDefault()
        await onCreate(name)
        setName('')
        setOpen(false)
      }}
    >
      <input
        autoFocus
        aria-label="Group name"
        placeholder="Group name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="rounded-full border border-line px-3 py-2 text-sm"
      />
      <button className={BUTTON} type="submit">
        Create
      </button>
    </form>
  )
}

function GroupSection({
  group,
  book,
  lessons,
  groups,
  onChange,
}: {
  group: Group | null
  book?: Book
  lessons: Lesson[]
  groups: Group[]
  onChange: () => Promise<void>
}) {
  const [over, setOver] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(group?.name ?? '')
  const [confirm, setConfirm] = useState(false)
  const title = group ? group.name : 'Not in a group'
  return (
    <section
      aria-label={title}
      className={`mt-8 rounded-2xl p-2 transition-colors ${over ? 'bg-blue-50 ring-2 ring-focus' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setOver(false)
        const id = e.dataTransfer.getData('text/lesson-id')
        if (id) {
          await moveLesson(id, group?.id ?? null)
          await onChange()
        }
      }}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {editing && group ? (
          <form
            className="flex gap-1"
            onSubmit={async (e) => {
              e.preventDefault()
              if (name.trim()) await renameGroup(group.id, name)
              setEditing(false)
              await onChange()
            }}
          >
            <input
              autoFocus
              aria-label="New group name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-md border border-line px-2 py-1"
            />
            <button className={BUTTON}>Save</button>
          </form>
        ) : (
          <h2 className="font-book text-xl font-semibold tracking-tight">
            {title}{' '}
            <span className="ml-1 rounded-full bg-hover px-2 py-0.5 align-middle font-sans text-xs font-semibold text-ink-soft">
              {lessons.length}
            </span>
          </h2>
        )}
        {book && !editing && (
          <Link
            to={bookPath(book.id, book.lastPage)}
            className="rounded-full bg-primary px-3 py-1 text-sm font-semibold text-on-primary hover:bg-primary-hover"
          >
            Open book
          </Link>
        )}
        {group && !editing && (
          <>
            <button className="text-sm text-ink-soft underline" onClick={() => setEditing(true)}>
              Rename
            </button>
            <button
              className="text-sm text-red-700 underline"
              onClick={async () => {
                if (!confirm) return setConfirm(true)
                await deleteGroup(group.id)
                await onChange()
              }}
            >
              {confirm ? 'Delete group? Lessons are kept' : 'Delete'}
            </button>
          </>
        )}
      </div>
      {lessons.length === 0 ? (
        <p className="text-sm text-ink-faint">
          {book
            ? 'No lessons yet. Open the book and pick one.'
            : 'Empty. Drag lessons here or use "Move to".'}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {lessons.map((l) => (
            <LessonCard key={l.id} lesson={l} groups={groups} onChange={onChange} />
          ))}
        </ul>
      )}
    </section>
  )
}
