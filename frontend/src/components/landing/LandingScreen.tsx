// SPDX-License-Identifier: GPL-3.0-or-later
// The landing page at / (PRD §23).
import '@fontsource-variable/literata'
import { useEffect, useState, type ReactNode } from 'react'
import { listLessons } from '../../lib/library'
import { SAMPLE_ID } from '../../lib/unsaved'
import { Link } from '../TopBar'
import { EditorDemo, PlayDemo, StudyDemo } from './FeatureDemos'
import { HeroDemo } from './HeroDemo'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'
const PRIMARY = `inline-block rounded-md bg-ink px-5 py-3 font-medium text-white hover:bg-ink/85 ${FOCUS}`
const SECONDARY = `inline-block rounded-md border border-ink/40 bg-white px-5 py-3 font-medium text-ink hover:border-ink ${FOCUS}`
const QUIET = `font-medium text-ink underline decoration-rule decoration-2 underline-offset-4 hover:decoration-ink ${FOCUS}`

const STEPS = [
  {
    title: 'Photograph a page',
    body: 'Take a photo of a book page with one diagram and the moves that follow it, or pick one from your gallery.',
  },
  {
    title: 'Check the board',
    body: 'The diagram is read into a position. Fix any piece that was misread, then the moves and notes are read from the text.',
  },
  {
    title: 'Study the lesson',
    body: 'Step through the moves and every variation on a real board, with the author’s notes at the moves they belong to.',
  },
]

function Feature({
  title,
  children,
  demo,
  flip = false,
}: {
  title: string
  children: ReactNode
  demo: ReactNode
  flip?: boolean
}) {
  return (
    <section className="grid items-center gap-8 border-t border-rule py-14 md:grid-cols-2 md:gap-14">
      <div className={flip ? 'md:order-2' : ''}>
        <h2 className="font-book text-3xl font-semibold tracking-tight text-ink">{title}</h2>
        <div className="mt-4 max-w-prose space-y-3 leading-relaxed text-ink-soft">{children}</div>
      </div>
      <div className={flip ? 'md:order-1' : ''}>{demo}</div>
    </section>
  )
}

export function LandingScreen() {
  const [hasLessons, setHasLessons] = useState(false)
  useEffect(() => {
    listLessons()
      .then((l) => setHasLessons(l.length > 0))
      .catch(() => {})
  }, [])

  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
        <Link to="/" className={`font-book text-xl font-semibold tracking-tight ${FOCUS}`}>
          ♞ PlayChessBooks
        </Link>
        <nav className="ml-auto flex items-center gap-1 text-sm">
          <Link to="/library" className={`rounded-md px-3 py-2 hover:bg-white ${FOCUS}`}>
            Library
          </Link>
          <Link to="/about" className={`rounded-md px-3 py-2 hover:bg-white ${FOCUS}`}>
            About
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5">
        <section className="grid items-center gap-10 pt-6 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] lg:gap-16 lg:pt-12">
          <div>
            <h1 className="font-book text-[clamp(2.6rem,6.5vw,4.6rem)] leading-[1.02] font-semibold tracking-tight">
              Play through your chess books.
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-soft">
              Photograph a page with a diagram and its moves. PlayChessBooks turns it into a lesson
              on a real board: step through the variations, guess the book’s moves, and play the
              position out against the computer.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={`/lesson/${SAMPLE_ID}`} className={PRIMARY}>
                Try the sample lesson
              </Link>
              <Link to="/import" className={SECONDARY}>
                Import a book page
              </Link>
              {hasLessons && (
                <Link to="/library" className={SECONDARY}>
                  Open your library
                </Link>
              )}
            </div>
            <p className="mt-5 text-sm text-ink-soft">
              Free and open source. No account, and your lessons stay in your browser.
            </p>
          </div>
          <HeroDemo />
        </section>

        <section className="border-t border-rule py-14" aria-labelledby="how">
          <h2 id="how" className="font-book text-3xl font-semibold tracking-tight">
            How it works
          </h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {STEPS.map((s, k) => (
              <li key={s.title} className="flex gap-4">
                <span
                  className="font-book text-5xl leading-none font-light text-ink/35"
                  aria-hidden="true"
                >
                  {k + 1}
                </span>
                <div>
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 leading-relaxed text-ink-soft">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <Feature title="Guess the move before you read" demo={<StudyDemo />}>
          <p>
            In Study mode the author’s notes stay hidden until you reach the move they belong to, so
            the book can’t give the answer away.
          </p>
          <p>
            Turn on Guess the move to play the book’s moves yourself. A wrong guess is rejected, the
            right one is played, and then you read why it works.
          </p>
          <p>
            <Link to={`/lesson/${SAMPLE_ID}`} className={QUIET}>
              Try it on the sample lesson
            </Link>
          </p>
        </Feature>

        <Feature title="Play it out against the computer" demo={<PlayDemo />} flip>
          <p>
            Take any position from the lesson and play it against Stockfish, with either side and at
            the strength you choose. It runs in your browser.
          </p>
          <p>
            Turn on the engine to see the evaluation bar and arrows for its two best moves, or leave
            it off and find the plan yourself.
          </p>
          <p>
            <Link to={`/lesson/${SAMPLE_ID}?mode=play`} className={QUIET}>
              Play the sample position
            </Link>
          </p>
        </Feature>

        <Feature title="Set up any position" demo={<EditorDemo />}>
          <p>
            No book page at hand? Place the pieces yourself, paste a FEN, or upload a photo of just
            a board.
          </p>
          <p>
            The editor tells you in plain words what makes a position illegal, then opens it for
            analysis or for a game against the computer.
          </p>
          <p>
            <Link to="/board" className={QUIET}>
              Set up a position
            </Link>
            <span className="ml-2 text-sm text-ink-soft">or upload a board image there</span>
          </p>
        </Feature>

        <section className="grid gap-8 border-t border-rule py-14 md:grid-cols-2 md:gap-14">
          <div>
            <h2 className="font-book text-3xl font-semibold tracking-tight">Private by default</h2>
            <p className="mt-4 max-w-prose leading-relaxed text-ink-soft">
              Your lessons are saved in this browser, not on a server, and there is no account to
              make. Photos are read once and deleted straight away. Back up your library to a file
              whenever you like.
            </p>
          </div>
          <div>
            <h2 className="font-book text-3xl font-semibold tracking-tight">Open source</h2>
            <p className="mt-4 max-w-prose leading-relaxed text-ink-soft">
              PlayChessBooks is free software under the GPL-3.0 license. Read the code, run your own
              copy, or help it read more kinds of books.
            </p>
            <p className="mt-4">
              <a href={SOURCE} className={QUIET}>
                View the source on GitHub
              </a>
            </p>
          </div>
        </section>

        <section className="border-t border-rule py-16 text-center">
          <h2 className="font-book text-[clamp(2rem,4.5vw,3rem)] leading-tight font-semibold tracking-tight">
            Open a book and start playing.
          </h2>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/import" className={PRIMARY}>
              Import a book page
            </Link>
            <Link to={`/lesson/${SAMPLE_ID}`} className={SECONDARY}>
              Try the sample lesson
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-6 text-sm text-ink-soft">
          <span>PlayChessBooks, GPL-3.0</span>
          <Link to="/about" className="hover:text-ink">
            About
          </Link>
          <a href={SOURCE} className="hover:text-ink">
            Source code
          </a>
        </div>
      </footer>
    </div>
  )
}
