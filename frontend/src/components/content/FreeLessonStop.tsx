// SPDX-License-Identifier: GPL-3.0-or-later
// Instead of a free book's lesson: that it needs an account (the book's first lessons are open to
// everyone), or that it couldn't be loaded.
import {
  freeBookBySlug,
  freeBookLessons,
  isOpenLesson,
  signUpTo,
  withAnAccount,
} from '../../content/freeBooks'
import { freeBookMeta } from '../../content/meta'
import { freeLessonPath, freeLessonPlace } from '../../lib/freeLessons'
import { Link } from '../TopBar'
import { ContentShell, PRIMARY, SECONDARY } from './ContentShell'

export function FreeLessonStop({
  id,
  why,
  onRetry,
}: {
  id: string
  why: 'locked' | 'failed'
  onRetry: () => void
}) {
  const place = freeLessonPlace(id)
  const book = freeBookBySlug(place.book)!
  const lesson = freeBookLessons(book).find((l) => l.slug === place.lesson)!
  const here = window.location.pathname + window.location.search
  const contents = `/free-books/${book.slug}#${lesson.slug}`
  const open = freeBookLessons(book).filter((l) => isOpenLesson(book, l.slug))
  return (
    <ContentShell head={freeBookMeta(book.slug)!}>
      <div data-testid={`free-lesson-${why}`} className="mx-auto max-w-xl py-10">
        <p className="text-sm text-ink-soft">
          {book.title}, {book.author}
        </p>
        <h1 className="mt-1 font-book text-3xl font-semibold tracking-tight">
          {lesson.label}: {lesson.title}
        </h1>
        {why === 'locked' ? (
          <>
            <p className="mt-4 text-lg leading-relaxed text-ink">
              Sign up free to open this lesson.
            </p>
            <p className="mt-2 leading-relaxed text-ink-soft">{withAnAccount(book)}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to={signUpTo(here)} className={PRIMARY}>
                Sign up free
              </Link>
              <Link to={`/login?next=${encodeURIComponent(here)}`} className={SECONDARY}>
                Sign in
              </Link>
            </div>
            <p className="mt-6 text-sm text-ink-soft">
              Open to everyone:{' '}
              {open.map((l, i) => (
                <span key={l.slug}>
                  {i > 0 && ', '}
                  <Link to={freeLessonPath(book.slug, l.slug)} className="text-link underline">
                    {l.label}
                  </Link>
                </span>
              ))}
              .{' '}
              <Link to={contents} className="text-link underline">
                All the lessons
              </Link>
            </p>
          </>
        ) : (
          <>
            <p role="alert" className="mt-4 leading-relaxed text-ink-soft">
              This lesson can’t be loaded right now. Please check your connection and try again.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" onClick={onRetry} className={PRIMARY}>
                Try again
              </button>
              <Link to={contents} className={SECONDARY}>
                All the lessons
              </Link>
            </div>
          </>
        )}
      </div>
    </ContentShell>
  )
}
