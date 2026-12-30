// SPDX-License-Identifier: GPL-3.0-or-later
// "Which classic chess book fits your style?" (/quiz) and one result page per book
// (/quiz/<book>), which is what people share. No account, nothing saved.
//
// The answers travel in the address (?a=120345), so the result page can say why the book fits
// and "Change my answers" opens the quiz with them filled in. Without them (a shared link, a
// search engine) the result page describes the book for anyone; its canonical address never has
// the answers.
import { useState } from 'react'
import { BOOKS, bookBySlug, type Book } from '../../content/books'
import { freeBookBySlug } from '../../content/freeBooks'
import { gameBySlug } from '../../content/games'
import {
  QUIZ,
  QUIZ_ALSO,
  QUIZ_ANGLE,
  decodeAnswers,
  encodeAnswers,
  quizRanking,
  quizReasons,
} from '../../content/quiz'
import { INDEX_META, quizResultMeta } from '../../content/meta'
import { navigate } from '../../lib/router'
import { Link } from '../TopBar'
import { CARD, ContentShell, Crumbs, OwnBooksOffer, PRIMARY, SECONDARY } from './ContentShell'
import { GameCard } from './ContentPages'

/** The answers in this page's address, if any (never during the static build). */
function answersInAddress(): number[] | null {
  if (typeof window === 'undefined') return null
  return decodeAnswers(new URLSearchParams(window.location.search).get('a'))
}

export function QuizPage() {
  const [answers, setAnswers] = useState<number[]>(() => answersInAddress() ?? [])
  const [step, setStep] = useState(0)
  const q = QUIZ[step]

  const answer = (i: number) => {
    const next = [...answers]
    next[step] = i
    setAnswers(next)
    if (step + 1 < QUIZ.length) return setStep(step + 1)
    const top = quizRanking(next)[0].slug
    navigate(`/quiz/${top}?a=${encodeAnswers(next)}`)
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
          {QUIZ.length} quick questions, about a minute. No sign-up. You’ll see why the book fits
          you, what it won’t do, and two others worth a look.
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
                onClick={() => setStep(step - 1)}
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
          <h2 className="mt-6 font-book text-2xl font-semibold" id="quiz-question">
            {q.question}
          </h2>
          {q.hint && <p className="mt-2 text-sm text-ink-soft">{q.hint}</p>}
          <div className="mt-5 grid gap-2" role="group" aria-labelledby="quiz-question">
            {q.options.map((o, i) => {
              const chosen = answers[step] === i
              return (
                <button
                  key={o.label}
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => answer(i)}
                  className={`rounded-xl border px-4 py-3 text-left font-medium hover:border-ink-soft hover:bg-hover ${
                    chosen ? 'border-ink bg-hover' : 'border-line bg-canvas'
                  }`}
                >
                  {o.label}
                  {chosen && <span className="ml-2 text-sm text-ink-soft">(your answer)</span>}
                </button>
              )
            })}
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
                <span className="block text-sm text-ink-soft">{QUIZ_ANGLE[b.slug]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ContentShell>
  )
}

/** A runner-up: the book and what sets it apart. */
function AlsoCard({ book }: { book: Book }) {
  return (
    <Link to={`/quiz/${book.slug}`} className={CARD}>
      <p className="text-sm font-semibold text-ink-soft">{QUIZ_ANGLE[book.slug]}</p>
      <h3 className="mt-1 font-book text-xl font-semibold">{book.title}</h3>
      <p className="mt-1 text-sm text-ink-soft">{book.author}</p>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">{book.summary}</p>
    </Link>
  )
}

export function QuizResultPage({ slug }: { slug: string }) {
  const [answers] = useState(answersInAddress)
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
  const free = freeBookBySlug(book.slug)
  // The answers only count when they lead to this book: an edited or old link shows the plain page.
  const ranking = answers ? quizRanking(answers) : null
  const mine = ranking && ranking[0].slug === book.slug ? answers : null
  const reasons = mine ? quizReasons(mine, book.slug) : []
  const others = (
    mine ? ranking!.slice(1, 3).map((r) => r.slug) : (QUIZ_ALSO[book.slug] ?? [])
  ).map((s) => bookBySlug(s)!)
  const tie = mine && ranking!.length > 1 && ranking![1].score === ranking![0].score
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
          {mine ? 'Your classic chess book is' : 'A quiz result'}
        </p>
        <h1 className="mt-2 font-book text-4xl font-semibold tracking-tight sm:text-5xl">
          {book.title}
        </h1>
        <p className="mt-2 text-lg text-ink-soft">by {book.author}</p>
        <p className="mt-6 text-lg leading-relaxed">{book.summary}</p>

        {mine && (
          <section className="mt-8 rounded-2xl border border-line bg-surface p-6">
            <h2 className="font-book text-2xl font-semibold">Why it fits you</h2>
            {reasons.length ? (
              <>
                <p className="mt-2 text-ink-soft">Mostly because you answered:</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 leading-relaxed">
                  {reasons.map((r) => (
                    <li key={r}>“{r}”</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2 leading-relaxed text-ink-soft">
                Your answers didn’t point strongly at any book, so this is a good general start.
              </p>
            )}
            <p className="mt-3 leading-relaxed text-ink-soft">{book.forWho}</p>
            {tie && (
              <p className="mt-3 leading-relaxed">
                <strong>Close call:</strong> {bookBySlug(ranking![1].slug)!.title} scored the same.
                Read about both and pick the one that sounds more like you.
              </p>
            )}
          </section>
        )}

        {!mine && (
          <section className="mt-8">
            <h2 className="font-book text-2xl font-semibold">Who it suits</h2>
            <p className="mt-2 leading-relaxed text-ink-soft">{book.forWho}</p>
          </section>
        )}

        <section className="mt-8">
          <h2 className="font-book text-2xl font-semibold">What it won’t do</h2>
          <p className="mt-2 leading-relaxed text-ink-soft">{book.notFor}</p>
        </section>

        <div className="mt-8 flex flex-wrap gap-3">
          {free ? (
            <Link to={`/free-books/${free.slug}`} className={PRIMARY}>
              Read its first lessons free
            </Link>
          ) : (
            game && (
              <Link to={`/games/${game.slug}/play?mode=study`} className={PRIMARY}>
                Play a famous game now
              </Link>
            )
          )}
          <Link to={`/chess-books/${book.slug}`} className={SECONDARY}>
            More about the book
          </Link>
          {mine ? (
            <Link to={`/quiz?a=${encodeAnswers(mine)}`} className={SECONDARY}>
              Change my answers
            </Link>
          ) : (
            <Link to="/quiz" className={SECONDARY}>
              Take the quiz
            </Link>
          )}
        </div>

        <section className="mt-12">
          <h2 className="font-book text-2xl font-semibold">Also worth a look</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {others.map((b) => (
              <AlsoCard key={b.slug} book={b} />
            ))}
          </div>
        </section>
        {game && (
          <section className="mt-12">
            <h2 className="font-book text-2xl font-semibold">A game in its spirit</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <GameCard game={game} />
            </div>
          </section>
        )}
        <OwnBooksOffer />
      </div>
    </ContentShell>
  )
}
