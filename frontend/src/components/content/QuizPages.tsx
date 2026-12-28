// SPDX-License-Identifier: GPL-3.0-or-later
// "Which classic chess book fits your style?" (/quiz) and one result page per book
// (/quiz/<book>), which is what people share. No account, nothing saved.
import { useState } from 'react'
import { BOOKS, bookBySlug } from '../../content/books'
import { gameBySlug } from '../../content/games'
import { QUIZ, quizResult } from '../../content/quiz'
import { INDEX_META, quizResultMeta } from '../../content/meta'
import { navigate } from '../../lib/router'
import { Link } from '../TopBar'
import { BookCard, GameCard } from './ContentPages'
import { ContentShell, Crumbs, OwnBooksOffer, PRIMARY, SECONDARY } from './ContentShell'

const ORDER = BOOKS.map((b) => b.slug)

export function QuizPage() {
  const [answers, setAnswers] = useState<number[]>([])
  const step = answers.length
  const q = QUIZ[step]

  const answer = (i: number) => {
    const next = [...answers, i]
    if (next.length < QUIZ.length) return setAnswers(next)
    navigate(`/quiz/${quizResult(next, ORDER)}`)
  }

  return (
    <ContentShell head={INDEX_META.quiz}>
      <div className="mx-auto max-w-2xl">
        <Crumbs
          trail={[
            ['/', 'Home'],
            ['/quiz', 'Quiz'],
          ]}
        />
        <h1 className="mt-3 font-book text-4xl font-semibold tracking-tight sm:text-5xl">
          Which classic chess book fits your style?
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-ink-soft">
          {QUIZ.length} quick questions, about a minute. No sign-up.
        </p>

        <section
          aria-live="polite"
          className="mt-8 rounded-2xl border border-line bg-surface p-6 shadow-lift sm:p-8"
        >
          <div className="flex items-center justify-between text-sm text-ink-soft">
            <span>
              Question {step + 1} of {QUIZ.length}
            </span>
            {step > 0 && (
              <button
                type="button"
                className="font-medium text-link hover:underline"
                onClick={() => setAnswers(answers.slice(0, -1))}
              >
                ← Back
              </button>
            )}
          </div>
          <div
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={QUIZ.length}
            aria-valuenow={step}
            aria-label="Quiz progress"
          >
            <div
              className="h-full rounded-full bg-marker transition-[width]"
              style={{ width: `${(step / QUIZ.length) * 100}%` }}
            />
          </div>
          <h2 className="mt-6 font-book text-2xl font-semibold">{q.question}</h2>
          <div className="mt-5 grid gap-2">
            {q.options.map((o, i) => (
              <button
                key={o.label}
                type="button"
                onClick={() => answer(i)}
                className="rounded-xl border border-line bg-canvas px-4 py-3 text-left font-medium hover:border-ink-soft hover:bg-hover"
              >
                {o.label}
              </button>
            ))}
          </div>
        </section>

        {/* Plain links, also in the static HTML: search engines can't answer the quiz. */}
        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">The books it can suggest</h2>
          <p className="mt-2 leading-relaxed text-ink-soft">
            Rather look around first? Each result has its own page.
          </p>
          <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {BOOKS.map((b) => (
              <li key={b.slug}>
                <Link to={`/quiz/${b.slug}`} className="font-semibold text-link underline">
                  {b.title}
                </Link>
                <span className="block text-sm text-ink-soft">{b.author}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ContentShell>
  )
}

export function QuizResultPage({ slug }: { slug: string }) {
  const book = bookBySlug(slug)
  if (!book)
    return (
      <ContentShell head={{ title: 'Quiz | PlayChessBooks', noindex: true }}>
        <Link to="/quiz" className="text-link underline">
          Take the quiz
        </Link>
      </ContentShell>
    )
  const game = gameBySlug(book.game)
  return (
    <ContentShell head={quizResultMeta(book.slug)!}>
      <div className="mx-auto max-w-3xl">
        <Crumbs
          trail={[
            ['/', 'Home'],
            ['/quiz', 'Quiz'],
            [`/quiz/${book.slug}`, book.title],
          ]}
        />
        <p className="mt-6 text-sm font-semibold tracking-wide text-ink-soft uppercase">
          Your classic chess book is
        </p>
        <h1 className="mt-2 font-book text-4xl font-semibold tracking-tight sm:text-5xl">
          {book.title}
        </h1>
        <p className="mt-2 text-lg text-ink-soft">by {book.author}</p>
        <p className="mt-6 text-lg leading-relaxed">{book.summary}</p>
        <p className="mt-3 leading-relaxed text-ink-soft">{book.forWho}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          {game && (
            <Link to={`/games/${game.slug}/play?mode=study`} className={PRIMARY}>
              Play a famous game now
            </Link>
          )}
          <Link to={`/chess-books/${book.slug}`} className={SECONDARY}>
            More about the book
          </Link>
          <Link to="/quiz" className={SECONDARY}>
            Take the quiz again
          </Link>
        </div>
        {game && (
          <section className="mt-12">
            <h2 className="font-book text-2xl font-semibold">A game in its spirit</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <GameCard game={game} />
            </div>
          </section>
        )}
        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">Other classics</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {BOOKS.filter((b) => b.slug !== book.slug)
              .slice(0, 2)
              .map((b) => (
                <BookCard key={b.slug} book={b} />
              ))}
          </div>
        </section>
        <OwnBooksOffer />
      </div>
    </ContentShell>
  )
}
