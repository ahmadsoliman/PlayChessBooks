// SPDX-License-Identifier: GPL-3.0-or-later
import type { Book } from '../../lib/books'
import { bookPath } from '../../lib/importSource'
import { readingOrder } from '../../lib/nextLesson'
import { countFinished, isDone, type ProgressMap } from '../../lib/progress'
import type { Lesson } from '../../types/lesson'
import { BookIcon } from '../icons'
import { Link } from '../TopBar'
import { ProgressBar, ProgressPill } from './Progress'

/** A cover made from the title: a coloured spine and the title set in the book face. */
export function BookCover({ title }: { title: string }) {
  let h = 0
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <div
      aria-hidden="true"
      className="relative flex h-24 w-[4.25rem] shrink-0 items-end overflow-hidden rounded-r-md rounded-l-sm p-1.5 shadow-lift"
      style={{ background: `hsl(${h} 38% 32%)` }}
    >
      <span className="absolute inset-y-0 left-1.5 w-px bg-white/25" />
      <span className="line-clamp-4 pl-1.5 font-book text-[0.6rem] leading-tight font-semibold text-white/95">
        {title}
      </span>
    </div>
  )
}

/**
 * The top of a PDF book's section in the library: its cover, how far the reader got, where to
 * go on, and the book's lessons as a table of contents in page order.
 */
export function BookHome({
  book,
  lessons,
  progress,
  hideDone,
}: {
  book: Book
  lessons: Lesson[]
  progress: ProgressMap
  /** Leave done lessons out of the contents; the counts still include them. */
  hideDone: boolean
}) {
  const ordered = readingOrder(lessons)
  const contents = hideDone ? ordered.filter((l) => !isDone(progress, l.id)) : ordered
  const done = countFinished(
    progress,
    ordered.map((l) => l.id),
  )
  const upNext =
    ordered.find((l) => progress[l.id]?.status === 'started') ??
    ordered.find((l) => !progress[l.id])
  return (
    <div className="mb-3 rounded-xl border border-line bg-surface p-3" data-testid="book-home">
      <div className="flex gap-3">
        <BookCover title={book.title} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="truncate font-book font-semibold">{book.title}</p>
          <p className="text-xs text-ink-faint">
            {book.pageCount} pages · {lessons.length} lesson{lessons.length === 1 ? '' : 's'} made
          </p>
          <ProgressBar done={done} total={ordered.length} />
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            {upNext && (
              <Link
                to={`/lesson/${encodeURIComponent(upNext.id)}`}
                className="flex min-w-0 max-w-full items-baseline gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary-hover"
              >
                <span className="shrink-0">
                  {progress[upNext.id] ? 'Continue:' : done ? 'Next:' : 'Start:'}
                </span>
                <span className="truncate">{upNext.title}</span>
              </Link>
            )}
            <Link
              to={bookPath(book.id, book.lastPage)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-medium hover:bg-hover"
            >
              <BookIcon />
              Open book at page {book.lastPage}
            </Link>
          </div>
        </div>
      </div>
      {contents.length > 0 && (
        <details className="mt-3 border-t border-line-soft pt-2" open={ordered.length <= 8}>
          <summary className="cursor-pointer py-1 text-sm font-semibold text-ink-soft">
            Contents
          </summary>
          <ol
            className="mt-1 divide-y divide-line-soft text-sm"
            aria-label={`${book.title} contents`}
          >
            {contents.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-1.5">
                <span className="w-12 shrink-0 text-xs text-ink-faint tabular-nums">
                  {l.source.book ? `p. ${l.source.book.page}` : ''}
                </span>
                <Link
                  to={`/lesson/${encodeURIComponent(l.id)}`}
                  className="min-w-0 flex-1 truncate font-book hover:underline"
                >
                  {l.title}
                </Link>
                <ProgressPill progress={progress[l.id]} />
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}
