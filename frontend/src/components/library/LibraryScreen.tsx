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
import {
  loadLibraryView,
  saveCollapsed,
  saveHideDone,
  saveSort,
  sortGroups,
  sortLessons,
  SORTS,
  UNGROUPED,
  type SortKey,
} from '../../lib/librarySort'
import { lastLessonId } from '../../lib/resume'
import { countFinished, isDone, loadProgress, type ProgressMap } from '../../lib/progress'
import { LibrarySkeleton } from './LibrarySkeleton'
import { localLibrary, moveLocalLibrary, type LocalLibrary } from '../../lib/localMove'
import { repo } from '../../lib/repo'
import { onNoAccess } from '../../lib/paywall'
import { isIosBrowserTab, keepStorage } from '../../lib/storage'
import { listBooks, sharedLessons, type Book } from '../../lib/books'
import { bookPath } from '../../lib/importSource'
import type { Group, Lesson } from '../../types/lesson'
import {
  BookIcon,
  ChevronIcon,
  DownloadIcon,
  ICON_BUTTON,
  LinkIcon,
  PencilIcon,
  TrashIcon,
} from '../icons'
import { groupPgn, pgnFileName } from '../../lib/export'
import { collectionUrl } from '../../lib/share'
import { copyText } from '../../lib/clipboard'
import { SHELF } from '../landing/contentLinks'
import { SiteFooter } from '../SiteFooter'
import { Link, TopBar } from '../TopBar'
import { OpenPdfButton } from '../content/OpenPdfButton'
import { BookHome } from './BookHome'
import { SharedBookHome } from './SharedBookHome'
import { PlanBanner } from '../billing/PlanBanner'
import { RepeatTrialNotice } from '../billing/RepeatTrialNotice'
import { LessonCard } from './LessonCard'
import { ProgressBar } from './Progress'
import { FirstRunTour } from './FirstRunTour'
import { NewGroupForm } from './NewGroupForm'
import { StudySummary } from '../study/StudyRecord'

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium whitespace-nowrap hover:border-line-strong hover:bg-hover'
/** The two main actions at the top, the same size side by side. */
const TOP_ACTION =
  'flex flex-1 items-center justify-center rounded-full px-4 py-2.5 text-center text-sm font-semibold whitespace-nowrap shadow-lift sm:w-44 sm:flex-none'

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
  const [progress, setProgress] = useState<ProgressMap>({})
  useEffect(() => {
    void loadProgress()
      .then(setProgress)
      .catch(() => undefined)
  }, [])

  const [sort, setSort] = useState<SortKey>('newest')
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [hideDone, setHideDone] = useState(false)
  useEffect(() => {
    void loadLibraryView()
      .then((v) => {
        setSort(v.sort)
        setCollapsed(v.collapsed)
        setHideDone(v.hideDone)
      })
      .catch(() => undefined)
  }, [])
  const changeSort = (key: SortKey) => {
    setSort(key)
    void saveSort(key).catch(() => undefined)
  }
  const changeHideDone = (hide: boolean) => {
    setHideDone(hide)
    void saveHideDone(hide).catch(() => undefined)
  }
  const changeCollapsed = (ids: string[]) => {
    setCollapsed(ids)
    void saveCollapsed(ids).catch(() => undefined)
  }
  const toggleGroup = (id: string) =>
    changeCollapsed(collapsed.includes(id) ? collapsed.filter((c) => c !== id) : [...collapsed, id])

  const refresh = useCallback(async () => {
    const [l, g, p] = await Promise.all([
      listLessons(),
      listGroups(),
      loadProgress().catch(() => null),
    ])
    setLessons(l)
    setGroups(g)
    if (p) setProgress(p)
  }, [])
  // null while loading; a failed load says so instead of looking like an empty library.
  const [loadFailed, setLoadFailed] = useState(false)
  const load = useCallback(() => {
    Promise.all([listLessons(), listGroups(), listBooks()]).then(
      ([l, g, b]) => {
        setLessons(l)
        setGroups(g)
        setBooks(b)
      },
      () => setLoadFailed(true),
    )
  }, [])
  useEffect(load, [load])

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
      onNoAccess(e, 'lesson')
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

  const shown = sortLessons(
    (lessons ?? []).filter((l) => lessonMatches(l, groups, query)),
    sort,
  )
  // "Not in a group" always comes last, whatever the sort.
  const sections: { group: Group | null; items: Lesson[] }[] = [
    ...sortGroups(groups, sort).map((g) => ({
      group: g,
      items: shown.filter((l) => l.groupId === g.id),
    })),
    { group: null, items: shown.filter((l) => !groups.some((g) => g.id === l.groupId)) },
  ]
  const visible = sections.filter(({ group, items }) => (group && !query) || items.length)
  const sectionId = (g: Group | null) => g?.id ?? UNGROUPED
  const allCollapsed =
    visible.length > 0 && visible.every((v) => collapsed.includes(sectionId(v.group)))
  // A search shows every match, done or not.
  const hiding = hideDone && !query
  const last = lessons?.find((l) => l.id === lastId && !(hiding && isDone(progress, l.id)))

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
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
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-10 sm:px-5">
        <RepeatTrialNotice className="mb-4" />
        <PlanBanner />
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
        <StudySummary />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="mr-auto w-full font-book text-3xl font-semibold tracking-tight sm:w-auto">
            Your lessons
          </h1>
          <div className="flex w-full gap-2 sm:w-auto" data-testid="library-actions">
            <Link
              to="/book"
              className={`${TOP_ACTION} bg-primary text-on-primary hover:bg-primary-hover`}
            >
              Open a PDF book
            </Link>
            <Link
              to="/import"
              className={`${TOP_ACTION} border border-line bg-surface text-ink hover:border-line-strong hover:bg-hover`}
            >
              Upload a book page
            </Link>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2" data-testid="library-search-row">
          {lessons && lessons.length > 0 && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lessons, players, books"
              aria-label="Search lessons"
              className="min-w-0 flex-1 rounded-full border border-line bg-surface px-4 py-2 text-sm placeholder:text-ink-faint sm:max-w-md"
            />
          )}
          <NewGroup onCreate={addGroup} />
        </div>

        {lessons && lessons.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              Sort
              <select
                aria-label="Sort groups and lessons"
                value={sort}
                onChange={(e) => changeSort(e.target.value as SortKey)}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink"
              >
                {SORTS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {!query && (
              <label className="flex cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-sm hover:border-line-strong hover:bg-hover">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-current"
                  checked={hideDone}
                  onChange={(e) => changeHideDone(e.target.checked)}
                />
                Hide done
              </label>
            )}
            {!query && visible.length > 0 && (
              <button
                type="button"
                className="rounded-full px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-hover hover:text-ink"
                onClick={() =>
                  changeCollapsed(allCollapsed ? [] : visible.map((v) => sectionId(v.group)))
                }
              >
                {allCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            )}
            {last && !query && (
              <Link
                to={`/lesson/${encodeURIComponent(last.id)}`}
                className={`${BUTTON} ml-auto flex max-w-full min-w-0 items-baseline gap-1.5`}
                aria-label={`Continue: ${last.title}`}
              >
                <span className="shrink-0 text-ink-soft">Continue:</span>
                <span className="truncate font-semibold">{last.title}</span>
                <span aria-hidden="true">→</span>
              </Link>
            )}
          </div>
        )}

        {message && (
          <p role="status" className="mt-3 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900">
            {message}
          </p>
        )}

        {lessons === null && !loadFailed && <LibrarySkeleton />}

        {lessons === null && loadFailed && (
          <div
            role="alert"
            className="mt-8 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4"
          >
            <p className="mr-auto text-ink-soft">Couldn’t load your lessons.</p>
            <button
              className={BUTTON}
              onClick={() => {
                setLoadFailed(false)
                load()
              }}
            >
              Try again
            </button>
          </div>
        )}

        {lessons?.length === 0 && <FirstRunTour />}

        {lessons?.length === 0 && (
          <div className="mt-8 rounded-2xl border-2 border-dashed border-line bg-surface p-6 text-center sm:p-10">
            <p className="font-book text-xl font-semibold">No lessons yet</p>
            <p className="mt-1 text-ink-soft">
              Take a photo of a chess book page with one diagram and turn it into a lesson.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link to="/book" className={BUTTON}>
                Open a PDF book
              </Link>
              <Link to="/import" className={BUTTON}>
                Upload a book page
              </Link>
              <Link to={'/sample'} className={BUTTON}>
                Try the sample lesson
              </Link>
            </div>
          </div>
        )}

        {query && shown.length === 0 && (
          <p className="mt-6 text-ink-soft">No lessons match “{query}”.</p>
        )}

        {visible.map(({ group, items }) => (
          <GroupSection
            key={sectionId(group)}
            group={group}
            book={books.find((b) => b.groupId === group?.id)}
            lessons={items}
            groups={groups}
            progress={progress}
            hideDone={hiding}
            onChange={refresh}
            // A search shows every match, so it opens every group.
            open={!!query || !collapsed.includes(sectionId(group))}
            onToggle={() => toggleGroup(sectionId(group))}
          />
        ))}

        {!query && <FreeShelf />}

        <footer className="mt-10 border-t border-line pt-4 text-sm text-ink-soft">
          <p>
            {inBrowser
              ? "Lessons are stored only in this browser. Clearing the site's data deletes them, so keep a backup."
              : 'Your lessons are saved in your account. You can also keep a backup file.'}{' '}
            {!inBrowser && (
              <Link to="/account" className="text-link underline">
                Account settings
              </Link>
            )}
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
              <Link to={'/sample'} className={BUTTON}>
                Open the sample lesson
              </Link>
            )}
          </div>
        </footer>
      </main>
      <SiteFooter />
    </div>
  )
}

/** The site's free books (/free-books), beside the reader's own. */
function FreeShelf() {
  return (
    <section aria-labelledby="free-shelf" className="mt-10" data-testid="free-shelf">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="free-shelf" className="font-book text-xl font-semibold">
          Free books
        </h2>
        <p className="text-sm text-ink-soft">They don’t use up your free lessons.</p>
      </div>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SHELF.map(([slug, title, author, lessons]) => (
          <li key={slug} className="rounded-xl border border-line bg-surface px-4 py-3">
            <p className="font-semibold">{title}</p>
            <p className="text-sm text-ink-soft">
              {author} · {lessons} lessons
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <OpenPdfButton slug={slug} className={BUTTON} label="Open the book" />
              <Link to={`/free-books/${slug}`} className={BUTTON}>
                See the lessons
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NewGroup({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <button className={BUTTON} onClick={() => setOpen(true)}>
        + New group
      </button>
    )
  return (
    <NewGroupForm
      className="w-full sm:w-auto"
      onCreate={async (name) => {
        await onCreate(name)
        setOpen(false)
      }}
      onCancel={() => setOpen(false)}
    />
  )
}

function GroupSection({
  group,
  book,
  lessons,
  groups,
  progress,
  hideDone,
  onChange,
  open,
  onToggle,
}: {
  group: Group | null
  book?: Book
  lessons: Lesson[]
  groups: Group[]
  progress: ProgressMap
  /** Leave done lessons out of the cards. The group's count, progress bar, PGN file and share
   * link still have them all. */
  hideDone: boolean
  onChange: () => Promise<void>
  open: boolean
  onToggle: () => void
}) {
  const [over, setOver] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(group?.name ?? '')
  const [confirm, setConfirm] = useState(false)
  const title = group ? group.name : 'Not in a group'
  const cards = hideDone ? lessons.filter((l) => !isDone(progress, l.id)) : lessons
  const hidden = lessons.length - cards.length
  // The group's share link, made ahead of the click: Safari only lets a page copy right after
  // the tap.
  const shareName = group?.name ?? 'Lessons'
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let live = true
    if (lessons.length) void collectionUrl(shareName, lessons).then((u) => live && setLink(u))
    return () => {
      live = false
    }
  }, [shareName, lessons])
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(t)
  }, [copied])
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
      <div className="mb-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${title}`}
          className={ICON_BUTTON}
        >
          <ChevronIcon open={open} />
        </button>
        {editing && group ? (
          <form
            className="flex min-w-0 flex-1 gap-1.5"
            onSubmit={async (e) => {
              e.preventDefault()
              if (name.trim()) await renameGroup(group.id, name)
              setEditing(false)
              await onChange()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setName(group.name)
                setEditing(false)
              }
            }}
          >
            <input
              autoFocus
              aria-label="New group name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 sm:max-w-sm"
            />
            <button className={BUTTON}>Save</button>
            <button
              type="button"
              className={BUTTON}
              onClick={() => {
                setName(group.name)
                setEditing(false)
              }}
            >
              Cancel
            </button>
          </form>
        ) : (
          <h2
            className="min-w-0 cursor-pointer truncate font-book text-xl font-semibold tracking-tight"
            onClick={onToggle}
          >
            {title}{' '}
            <span className="ml-1 rounded-full bg-hover px-2 py-0.5 align-middle font-sans text-xs font-semibold text-ink-soft">
              {lessons.length + (book?.shared ? sharedLessons(book).length : 0)}
            </span>
          </h2>
        )}
        {!editing &&
          !book &&
          countFinished(
            progress,
            lessons.map((l) => l.id),
          ) > 0 && (
            <span className="ml-2 hidden sm:inline-flex">
              <ProgressBar
                done={countFinished(
                  progress,
                  lessons.map((l) => l.id),
                )}
                total={lessons.length}
              />
            </span>
          )}
        {!editing && (
          <div className="ml-auto flex shrink-0 items-center gap-0.5" data-testid="group-actions">
            {book && !open && (
              <Link
                to={bookPath(book.id, book.lastPage)}
                className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary-hover"
              >
                <BookIcon />
                Open book
              </Link>
            )}
            {copied && (
              <span
                role="status"
                className="mr-1 hidden text-xs font-medium text-ink-soft sm:inline"
              >
                Link copied · moves only
              </span>
            )}
            {lessons.length > 0 && (
              <>
                <button
                  className={ICON_BUTTON}
                  title="Download all as one PGN file"
                  aria-label={`Download ${title} as PGN`}
                  onClick={() =>
                    download(pgnFileName(shareName), groupPgn(lessons), 'application/x-chess-pgn')
                  }
                >
                  <DownloadIcon />
                </button>
                <button
                  className={ICON_BUTTON}
                  title="Copy a share link to these lessons (moves only, without the book's text)"
                  aria-label={`Copy share link to ${title}`}
                  disabled={!link}
                  onClick={async () => link && setCopied(await copyText(link))}
                >
                  {copied ? <span aria-hidden="true">✓</span> : <LinkIcon />}
                </button>
              </>
            )}
            {group && (
              <>
                <button
                  className={ICON_BUTTON}
                  title="Rename group"
                  aria-label={`Rename ${group.name}`}
                  onClick={() => setEditing(true)}
                >
                  <PencilIcon />
                </button>
                {confirm ? (
                  <button
                    className="rounded-full px-2.5 py-1 text-sm font-medium text-red-700 hover:bg-red-50"
                    onBlur={() => setConfirm(false)}
                    autoFocus
                    onClick={async () => {
                      await deleteGroup(group.id)
                      await onChange()
                    }}
                  >
                    Delete group? Lessons are kept
                  </button>
                ) : (
                  <button
                    className={`${ICON_BUTTON} hover:text-red-700`}
                    title="Delete group"
                    aria-label={`Delete ${group.name}`}
                    onClick={() => setConfirm(true)}
                  >
                    <TrashIcon />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {open && book && !book.shared && (
        <BookHome book={book} lessons={lessons} progress={progress} hideDone={hideDone} />
      )}
      {open && book?.shared && <SharedBookHome book={book} progress={progress} />}
      {!open || (book?.shared && !lessons.length) ? null : lessons.length === 0 ? (
        <p className="text-sm text-ink-faint">
          {book
            ? 'No lessons yet. Open the book and pick one.'
            : 'Empty. Drag lessons here or use "Move to".'}
        </p>
      ) : (
        <>
          {cards.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {cards.map((l) => (
                <LessonCard
                  key={l.id}
                  lesson={l}
                  groups={groups}
                  progress={progress[l.id]}
                  onChange={onChange}
                />
              ))}
            </ul>
          )}
          {hidden > 0 && (
            <p className="mt-2 text-sm text-ink-soft" data-testid="done-hidden">
              {hidden} done lesson{hidden === 1 ? '' : 's'} hidden
            </p>
          )}
        </>
      )}
    </section>
  )
}
