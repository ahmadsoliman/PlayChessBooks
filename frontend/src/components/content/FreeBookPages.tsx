// SPDX-License-Identifier: GPL-3.0-or-later
// The free books: the shelf, and a book's contents with a link to each of its lessons. Rendered
// in the browser and, at build time, to static HTML (src/prerender.tsx).
import { useEffect } from 'react'
import {
  FREE_BOOKS,
  freeBookBySlug,
  freeBookLessons,
  type FreeBook,
  type FreeLesson,
  type FreeSection,
} from '../../content/freeBooks'
import { INDEX_META, freeBookMeta } from '../../content/meta'
import { freeLessonPath } from '../../lib/freeLessons'
import { Link } from '../TopBar'
import { Board, Missing, Title } from './ContentPages'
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
        lead="Whole books whose copyright has ended. Read the author’s own words, step through every variation and guess each move before it is played. No account needed."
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

function Section({ book, section }: { book: FreeBook; section: FreeSection }) {
  return (
    <section className="mt-6">
      <h3 className="font-semibold text-ink">{section.title}</h3>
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
                  <span className="shrink-0">{size(l)}</span>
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

export function FreeBookPage({ slug }: { slug: string }) {
  const book = freeBookBySlug(slug)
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
        <Link to={`/chess-books/${book.slug}`} className={SECONDARY}>
          Who the book is for
        </Link>
      </div>
      <p className="mt-4 text-sm text-ink-soft">
        {lessons.length} lessons, free and open to everyone. They don’t count as one of your free
        lessons.
      </p>

      <div className="mt-10 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-12">
          {book.chapters.map((c) => (
            <section key={c.label}>
              <p className="text-sm text-ink-soft">{c.label}</p>
              <h2 className="mt-1 font-book text-2xl font-semibold">{c.title}</h2>
              {c.text?.map((p) => (
                <p
                  key={p.slice(0, 32)}
                  className="mt-3 max-w-prose font-book leading-relaxed text-ink-soft"
                >
                  {p}
                </p>
              ))}
              {c.sections.map((s) => (
                <Section key={s.title} book={book} section={s} />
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
