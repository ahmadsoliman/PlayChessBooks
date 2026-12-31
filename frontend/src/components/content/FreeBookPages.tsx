// SPDX-License-Identifier: GPL-3.0-or-later
// The free books: the shelf, and a book's contents with a link to each of its lessons. Rendered
// in the browser and, at build time, to static HTML (src/prerender.tsx).
import { useEffect, useState } from 'react'
import {
  FREE_BOOKS,
  freeBookBySlug,
  freeBookLessons,
  isOpenLesson,
  signUpTo,
  withAnAccount,
  type FreeBook,
  type FreeLesson,
  type FreeSection,
} from '../../content/freeBooks'
import { INDEX_META, freeBookMeta } from '../../content/meta'
import { useAuth } from '../../lib/auth'
import { freeLessonPath } from '../../lib/freeLessons'
import { LockIcon } from '../billing/LockBadge'
import { Link } from '../TopBar'
import { Board, Missing, Title } from './ContentPages'
import { OpenPdfButton } from './OpenPdfButton'
import { StudySummary } from '../study/StudyRecord'
import { CARD, ContentShell, OwnBooksOffer, PRIMARY, SECONDARY } from './ContentShell'

export function FreeBooksPage() {
  return (
    <ContentShell head={INDEX_META.freeBooks}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/free-books', 'Free chess books'],
        ]}
        title="Free chess books, on a real board"
        lead="Whole books whose copyright has ended. Read the author’s own words, step through every variation and guess each move before it is played. The first lessons are open to everyone, and a free account opens the rest."
      />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FREE_BOOKS.map((b) => (
          <Link key={b.slug} to={`/free-books/${b.slug}`} className={CARD}>
            <p className="text-sm text-ink-soft">
              {b.author}, {b.year}
            </p>
            <h2 className="mt-1 font-book text-xl font-semibold">{b.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{b.summary}</p>
            <p className="mt-3 text-xs font-medium tracking-wide text-ink-faint uppercase">
              {freeBookLessons(b).length} lessons · free
            </p>
          </Link>
        ))}
      </div>
      <OwnBooksOffer />
    </ContentShell>
  )
}

/** What a lesson holds, in a word or two. */
const size = (l: FreeLesson) =>
  l.moves === 0 ? 'A position to play out' : l.moves === 1 ? '1 move' : `${l.moves} moves`

/** Text that only signed-in readers have: how to get it, or that it is on its way. */
function LockedText({ book, state }: { book: FreeBook; state: TextState }) {
  if (state === 'loading') return null
  return (
    <p className="mt-2 text-sm text-ink-soft">
      {state === 'failed' ? (
        'The text here can’t be loaded right now.'
      ) : (
        <Link to={signUpTo(`/free-books/${book.slug}`)} className="text-link underline">
          Sign up free to read this section
        </Link>
      )}
    </p>
  )
}

type TextState = 'signedOut' | 'loading' | 'failed'

function Section({
  book,
  section,
  state,
  locks,
}: {
  book: FreeBook
  section: FreeSection
  state: TextState
  /** The lessons that need an account show it. */
  locks: boolean
}) {
  return (
    <section className="mt-6">
      <h3 className="font-semibold text-ink">{section.title}</h3>
      {section.locked && <LockedText book={book} state={state} />}
      {section.text && (
        <details className="mt-2 max-w-prose rounded-xl border border-line-soft p-4">
          <summary className="cursor-pointer font-medium">Read this section</summary>
          <div className="mt-3 space-y-3 font-book leading-relaxed text-ink-soft">
            {section.text.map((p) => (
              <p key={p.slice(0, 32)}>{p}</p>
            ))}
            {section.boards?.map((b) => (
              <div key={b.label} className="space-y-3 pt-3">
                <Board fen={`${b.fen} w - - 0 1`} label={b.label} />
                {b.text.map((p) => (
                  <p key={p.slice(0, 32)}>{p}</p>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
      {section.lessons.length > 0 && (
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {section.lessons.map((l) => (
            <li key={l.slug} id={l.slug} className="scroll-mt-20">
              <Link
                to={freeLessonPath(book.slug, l.slug)}
                className="block h-full rounded-xl border border-line bg-surface px-4 py-3 transition-colors hover:border-ink-soft"
              >
                <span className="flex items-baseline justify-between gap-3 text-xs text-ink-soft">
                  <span>{l.label}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {size(l)}
                    {locks && !isOpenLesson(book, l.slug) && (
                      <span title="Opens with a free account" data-testid="needs-account">
                        <LockIcon />
                        <span className="sr-only">Opens with a free account</span>
                      </span>
                    )}
                  </span>
                </span>
                <span className="mt-0.5 block font-medium text-ink">{l.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** The book's contents page: with all its text once the reader is signed in. */
function useFreeBook(slug: string, signedIn: boolean) {
  const [full, setFull] = useState<FreeBook | 'failed' | null>(null)
  useEffect(() => {
    if (!signedIn) return
    let live = true
    void import('../../lib/freeLibrary')
      .then((m) => m.loadLibraryBook(slug))
      .then(
        (b) => live && setFull(b),
        () => live && setFull('failed'),
      )
    return () => {
      live = false
    }
  }, [slug, signedIn])
  const state: TextState = !signedIn ? 'signedOut' : full === 'failed' ? 'failed' : 'loading'
  const book = signedIn && full && full !== 'failed' ? full : freeBookBySlug(slug)
  return { book, state }
}

export function FreeBookPage({ slug }: { slug: string }) {
  const signedIn = useAuth().status === 'signedIn'
  const { book, state } = useFreeBook(slug, signedIn)
  // Back from a lesson: to its place in the list, not to the top of a long page.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'center' })
  }, [])
  if (!book) return <Missing what="book" back="/free-books" />
  const lessons = freeBookLessons(book)
  return (
    <ContentShell head={freeBookMeta(book.slug)!}>
      <Title
        trail={[
          ['/', 'Home'],
          ['/free-books', 'Free chess books'],
          [`/free-books/${book.slug}`, book.title],
        ]}
        title={book.title}
        lead={`${book.author}, ${book.year}. ${book.summary}`}
      />
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to={freeLessonPath(book.slug, lessons[0].slug)} className={PRIMARY}>
          Start with the first lesson
        </Link>
        {signedIn ? (
          <OpenPdfButton slug={book.slug} className={SECONDARY} />
        ) : (
          <Link to={signUpTo(`/free-books/${book.slug}`)} className={SECONDARY}>
            Sign up free for the whole book
          </Link>
        )}
      </div>
      <p className="mt-4 max-w-prose text-sm text-ink-soft" data-testid="free-book-access">
        {signedIn
          ? `All ${lessons.length} lessons are open to you, and they don’t count as one of your free lessons. The PDF has a border on every lesson: click one to open it.`
          : `The first ${book.free.length} of the ${lessons.length} lessons are open to everyone. ${withAnAccount(book)}`}
      </p>
      <p className="mt-2 text-sm">
        <Link to={`/chess-books/${book.slug}`} className="text-link underline">
          Who the book is for
        </Link>
      </p>
      <StudySummary quiet className="mt-6" />

      <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-12">
          {book.chapters.map((c) => (
            <section key={c.label}>
              <p className="text-sm text-ink-soft">{c.label}</p>
              <h2 className="mt-1 font-book text-2xl font-semibold">{c.title}</h2>
              {c.locked && state === 'failed' && <LockedText book={book} state={state} />}
              {c.text?.map((p) => (
                <p
                  key={p.slice(0, 32)}
                  className="mt-3 max-w-prose font-book leading-relaxed text-ink-soft"
                >
                  {p}
                </p>
              ))}
              {c.sections.map((s) => (
                <Section key={s.title} book={book} section={s} state={state} locks={!signedIn} />
              ))}
            </section>
          ))}
        </div>
        <aside className="rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-ink-soft lg:sticky lg:top-20">
          <h2 className="font-book text-lg font-semibold text-ink">About this edition</h2>
          <p className="mt-2">{book.credit}</p>
          <p className="mt-2">
            <a href={book.source_url} className="text-link underline">
              {book.source_name}
            </a>
          </p>
          <p className="mt-3">
            The words are the author’s. We wrote the moves in today’s notation (e4 for P-K4), wrote
            out the short names of the pieces, added the lesson titles, and put anything else of
            ours in [square brackets].
          </p>
          {book.left_out.map((p) => (
            <p key={p.slice(0, 32)} className="mt-3">
              {p}
            </p>
          ))}
        </aside>
      </div>
      <OwnBooksOffer />
    </ContentShell>
  )
}
