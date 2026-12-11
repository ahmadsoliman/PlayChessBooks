// SPDX-License-Identifier: GPL-3.0-or-later
// The landing page at / (PRD §23).
import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import { listLessons } from '../../lib/library'
import { SAMPLE_ID } from '../../lib/unsaved'
import { Link, TopBar } from '../TopBar'
import { BookDemo, EditorDemo, PlayDemo, StudyDemo } from './FeatureDemos'
import { HeroDemo } from './HeroDemo'

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
const FOCUS = ''
const PRIMARY = `inline-flex items-center rounded-full bg-primary px-6 py-3 font-semibold text-on-primary shadow-lift hover:bg-primary-hover ${FOCUS}`
const SECONDARY = `inline-flex items-center rounded-full border border-line bg-surface px-6 py-3 font-semibold text-ink hover:border-ink-soft ${FOCUS}`
const QUIET = `font-semibold text-ink underline decoration-marker decoration-[3px] underline-offset-[5px] hover:decoration-ink ${FOCUS}`

const STEPS = [
  {
    title: 'Photograph a page or open a PDF',
    body: 'Take a photo of a book page with one diagram and the moves that follow it, or open the whole book as a PDF and pick a lesson.',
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
  const signedIn = useAuth().status === 'signedIn'
  useEffect(() => {
    if (!signedIn) return
    listLessons()
      .then((l) => setHasLessons(l.length > 0))
      .catch(() => {})
  }, [signedIn])

  return (
    <div className="min-h-dvh bg-page text-ink">
      <TopBar />

      <main className="mx-auto max-w-6xl px-5">
        <section className="grid items-center gap-10 pt-6 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] lg:gap-16 lg:pt-12">
          <div>
            <h1 className="font-book text-[clamp(2.7rem,7vw,5rem)] leading-[0.98] font-semibold tracking-[-0.03em]">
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
              <Link to="/book" className={SECONDARY}>
                Open a PDF book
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
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface font-book text-xl font-semibold text-ink"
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

        <Feature title="Read a whole book" demo={<BookDemo />} flip>
          <p>
            Open a chess book as a PDF. Every lesson on its pages, a diagram with the moves and
            notes below it, gets a border as you scroll.
          </p>
          <p>
            Pick one to turn it into a lesson, or just load its position. Either way you check the
            board first. The PDF file stays on your device, and books with their own text skip the
            slow reading step.
          </p>
          <p>
            <Link to="/book" className={QUIET}>
              Open a PDF book
            </Link>
          </p>
        </Feature>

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
              Your lessons and books are saved in your own account, and only you can open them.
              Photos are read once and deleted straight away. Back up your library to a file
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
