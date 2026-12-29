// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react'
import type { FreeLesson } from '../../content/freeBooks'
import { sharedLessons, type Book } from '../../lib/books'
import { bookPath } from '../../lib/importSource'
import { lessonPath } from '../../lib/lessonPath'
import { countFinished, type ProgressMap } from '../../lib/progress'
import { freeLessonPlace } from '../../lib/freeLessons'
import { BookIcon } from '../icons'
import { Link } from '../TopBar'
import { BookCover } from './BookHome'
import { ProgressBar } from './Progress'

/** One of the site's free books in the reader's library: like BookHome, with the lessons the book
 * came with. Their list is the book's own page. */
export function SharedBookHome({ book, progress }: { book: Book; progress: ProgressMap }) {
  const [names, setNames] = useState<Map<string, FreeLesson>>(new Map())
  useEffect(() => {
    let live = true
    void import('../../content/freeBooks')
      .then(({ freeBookBySlug, freeBookLessons }) => {
        const free = freeBookBySlug(book.shared!)
        if (live && free) setNames(new Map(freeBookLessons(free).map((l) => [l.slug, l])))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [book.shared])
  const lessons = sharedLessons(book)
  const done = countFinished(
    progress,
    lessons.map((l) => l.id),
  )
  const next =
    lessons.find((l) => progress[l.id]?.status === 'started') ??
    lessons.find((l) => !progress[l.id])
  const name = next && names.get(freeLessonPlace(next.id).lesson)
  return (
    <div className="mb-3 rounded-xl border border-line bg-surface p-3" data-testid="shared-book">
      <div className="flex gap-3">
        <BookCover title={book.title} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="truncate font-book font-semibold">{book.title}</p>
          <p className="text-xs text-ink-faint">
            {book.pageCount} pages · {lessons.length} lessons · free book
          </p>
          <ProgressBar done={done} total={lessons.length} />
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            {next && name && (
              <Link
                to={lessonPath(next.id, {
                  mode: 'study',
                  back: bookPath(book.id, next.region.page, next.region.id),
                })}
                className="flex min-w-0 max-w-full items-baseline gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-on-primary hover:bg-primary-hover"
              >
                <span className="shrink-0">
                  {progress[next.id] ? 'Continue:' : done ? 'Next:' : 'Start:'}
                </span>
                <span className="truncate">
                  {name.label}, {name.title}
                </span>
              </Link>
            )}
            <Link
              to={bookPath(book.id, book.lastPage)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-medium hover:bg-hover"
            >
              <BookIcon />
              Open book at page {book.lastPage}
            </Link>
            <Link
              to={`/free-books/${book.shared}`}
              className="inline-flex items-center rounded-full border border-line px-3 py-1.5 text-sm font-medium hover:bg-hover"
            >
              See the lessons
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
