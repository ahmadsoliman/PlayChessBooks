// SPDX-License-Identifier: GPL-3.0-or-later
// The landing page at / (PRD §23).
import { lazy, Suspense, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import { BILLING_ENABLED, price, TRIAL_DAYS, useAccess } from '../../lib/billing'
import { Link, TopBar } from '../TopBar'
import { HeroDemo } from './HeroDemo'
import { LANDING_GAMES, LANDING_LISTS } from './contentLinks'

// The feature demos are below the fold and bring the rules engine (the editor demo checks
// positions), so they load after the first screen.
const demos = () => import('./FeatureDemos')
const BookDemo = lazy(() => demos().then((m) => ({ default: m.BookDemo })))
const StudyDemo = lazy(() => demos().then((m) => ({ default: m.StudyDemo })))
const PlayDemo = lazy(() => demos().then((m) => ({ default: m.PlayDemo })))
const EditorDemo = lazy(() => demos().then((m) => ({ default: m.EditorDemo })))
const CoachDemo = lazy(() => demos().then((m) => ({ default: m.CoachDemo })))
const FamousGameDemo = lazy(() => demos().then((m) => ({ default: m.FamousGameDemo })))
const DEMO_SPACE = <div className="mx-auto aspect-square w-full max-w-[19rem]" />

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
const FOCUS = ''
const PRIMARY = `inline-flex items-center rounded-full bg-primary px-6 py-3 font-semibold text-on-primary shadow-lift hover:bg-primary-hover ${FOCUS}`
const SECONDARY = `inline-flex items-center rounded-full border border-line bg-surface px-6 py-3 font-semibold text-ink hover:border-ink-soft ${FOCUS}`
const QUIET = `font-semibold text-ink underline decoration-marker decoration-[3px] underline-offset-[5px] hover:decoration-ink ${FOCUS}`

const CARD =
  'block rounded-2xl border border-line bg-surface p-5 shadow-lift transition-colors hover:border-ink-soft'

const PRICE_LINE = `${TRIAL_DAYS} days free, then ${price('month')} a month or ${price('year')} a year. Cancel any time.`

/** Where "Start your free week" goes, or null when there's nothing to offer: billing is off
 * (self-hosted copies), or the account already has a plan or access. Signed out, it starts with
 * sign-up; the app then shows the free-week offer. */
function useFreeWeekLink(): string | null {
  const auth = useAuth()
  const access = useAccess()
  if (!BILLING_ENABLED || auth.status === 'loading') return null
  if (auth.status !== 'signedIn') return `/signup?next=${encodeURIComponent('/library')}`
  return access.status === 'ready' && !access.access.has_access ? '/pricing' : null
}

const STEPS = [
  {
    title: 'Open a PDF or photograph a page',
    body: 'Open the whole book as a PDF and pick a lesson, or take a photo of a page with one diagram and the moves that follow it.',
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
      <div className={flip ? 'md:order-1' : ''}>
        <Suspense fallback={DEMO_SPACE}>{demo}</Suspense>
      </div>
    </section>
  )
}

export function LandingScreen() {
  const freeWeek = useFreeWeekLink()
  return (
    <div className="min-h-dvh bg-page text-ink">
      {/* Only the Library link here, when signed in: the other tools are in the app's header. */}
      <TopBar landing />

      <main className="mx-auto max-w-6xl px-5">
        <section className="grid items-center gap-10 pt-6 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,29rem)] lg:gap-16 lg:pt-12">
          <div>
            <h1 className="font-book text-[clamp(2.7rem,7vw,5rem)] leading-[0.98] font-semibold tracking-[-0.03em]">
              Play through your chess books.
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-soft">
              Open your chess book as a PDF, or photograph a page. PlayChessBooks turns its diagrams
              and moves into lessons on a real board: step through the variations, guess the book’s
              moves, ask the AI coach why, and play the position out against the computer.
            </p>
            {freeWeek ? (
              <>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link to={freeWeek} className={PRIMARY}>
                    Start your free week
                  </Link>
                  <Link to={'/sample'} className={SECONDARY}>
                    Try the sample lesson
                  </Link>
                </div>
                <p className="mt-5 text-sm text-ink-soft" data-testid="landing-price">
                  {PRICE_LINE}{' '}
                  <Link
                    to="/pricing"
                    className="font-semibold text-ink underline underline-offset-2"
                  >
                    See the plan
                  </Link>
                </p>
              </>
            ) : (
              <>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link to={'/sample'} className={PRIMARY}>
                    Try the sample lesson
                  </Link>
                  <Link to="/book" className={SECONDARY}>
                    Open a PDF book
                  </Link>
                  <Link to="/import" className={SECONDARY}>
                    Upload a book page
                  </Link>
                </div>
                <p className="mt-5 text-sm text-ink-soft">
                  {BILLING_ENABLED
                    ? 'Your lessons are saved in your account, on every device.'
                    : 'Free and open source. Sign up free; your lessons are saved in your account.'}
                </p>
              </>
            )}
            <p className="mt-2 text-sm text-ink-soft">
              No book at hand?{' '}
              <Link to="/games" className="font-semibold text-ink underline underline-offset-2">
                Play a famous game
              </Link>{' '}
              or{' '}
              <Link to="/quiz" className="font-semibold text-ink underline underline-offset-2">
                find the classic book for you
              </Link>
              , no account needed.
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
            board first. The PDF stays on your device unless you choose to keep it in your account,
            and books with their own text skip the slow reading step.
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
            <Link to={'/sample'} className={QUIET}>
              Try it on the sample lesson
            </Link>
          </p>
        </Feature>

        <Feature title="Ask the AI coach why" demo={<CoachDemo />} flip>
          <p>
            Stuck on a move? Ask the coach why the book played it, what the author means, or what
            the plan is, in your own words and your own language.
          </p>
          <p>
            It explains a missed guess without giving the answer away, sums up a lesson when you
            finish, and reviews your games against the computer. Its answers are built on
            Stockfish’s analysis, and every move it names is checked before you see it.
          </p>
        </Feature>

        <Feature title="Play it out against the computer" demo={<PlayDemo />}>
          <p>
            Take any position from the lesson and play it against Stockfish, with either side and at
            the strength you choose. It runs in your browser.
          </p>
          <p>
            Turn on the engine to see the evaluation bar and arrows for its two best moves, or leave
            it off and find the plan yourself.
          </p>
          <p>
            <Link to={'/sample?mode=play'} className={QUIET}>
              Play the sample position
            </Link>
          </p>
        </Feature>

        <Feature title="Set up any position" demo={<EditorDemo />} flip>
          <p>
            No book page at hand? Place the pieces yourself, paste a FEN, or upload a photo of just
            a board.
          </p>
          <p>
            The editor tells you in plain words what makes a position illegal, then opens it for
            analysis or for a game against the computer.
          </p>
        </Feature>

        <Feature title="Start with a famous game" demo={<FamousGameDemo />}>
          <p>
            No book yet? Play through a classic like Morphy’s Opera Game or the Immortal Game,
            guessing each move, with our notes on what makes it work. No account needed.
          </p>
          <ul className="space-y-1">
            {LANDING_GAMES.map(([slug, name, year]) => (
              <li key={slug}>
                <Link to={`/games/${slug}`} className="text-ink underline underline-offset-2">
                  {name}
                </Link>{' '}
                <span className="text-sm">({year})</span>
              </li>
            ))}
          </ul>
          <p>
            <Link to="/games" className={QUIET}>
              See all famous games
            </Link>
          </p>
        </Feature>

        <section className="border-t border-rule py-14" aria-labelledby="classics">
          <h2 id="classics" className="font-book text-3xl font-semibold tracking-tight">
            Find your next chess book
          </h2>
          <p className="mt-4 max-w-prose leading-relaxed text-ink-soft">
            Not sure which book to open? Start here, then bring your own copy and play through it.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <Link to="/quiz" className={CARD}>
              <h3 className="font-book text-xl font-semibold">Which classic fits your style?</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                Six quick questions, about a minute. Get the classic chess book that suits how you
                play.
              </p>
              <span className="mt-4 inline-block font-semibold text-ink">Take the quiz →</span>
            </Link>
            <Link to="/chess-books" className={CARD}>
              <h3 className="font-book text-xl font-semibold">Classic chess books</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                What Capablanca, Nimzowitsch, Lasker and others teach, and who each book is for.
              </p>
              <span className="mt-4 inline-block font-semibold text-ink">Browse the books →</span>
            </Link>
            <Link to="/openings" className={CARD}>
              <h3 className="font-book text-xl font-semibold">Openings, through famous games</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                The ideas behind the King’s Gambit, the Caro-Kann and more, each with a game that
                shows them.
              </p>
              <span className="mt-4 inline-block font-semibold text-ink">See the openings →</span>
            </Link>
          </div>
          <p className="mt-6 text-sm text-ink-soft">
            Best classic chess books for{' '}
            {LANDING_LISTS.map(([slug, label], k) => (
              <span key={slug}>
                {k > 0 && (k === LANDING_LISTS.length - 1 ? ' and ' : ', ')}
                <Link
                  to={`/best-chess-books/${slug}`}
                  className="text-ink underline underline-offset-2"
                >
                  {label}
                </Link>
              </span>
            ))}
            .
          </p>
        </section>

        {freeWeek && (
          <section
            className="my-6 grid items-center gap-6 rounded-3xl border border-line bg-surface p-7 shadow-lift sm:p-10 md:grid-cols-[1fr_auto]"
            aria-labelledby="free-week"
          >
            <div>
              <h2 id="free-week" className="font-book text-3xl font-semibold tracking-tight">
                Try every feature free for a week.
              </h2>
              <p className="mt-3 max-w-prose leading-relaxed text-ink-soft">
                Read your PDFs and photos into lessons, study with Guess the move, ask the coach,
                and play positions out against the engine. {PRICE_LINE}
              </p>
            </div>
            <Link to={freeWeek} className={`${PRIMARY} justify-self-start md:justify-self-end`}>
              Start your free week
            </Link>
          </section>
        )}

        <section className="grid gap-8 border-t border-rule py-14 md:grid-cols-2 md:gap-14">
          <div>
            <h2 className="font-book text-3xl font-semibold tracking-tight">Private by default</h2>
            <p className="mt-4 max-w-prose leading-relaxed text-ink-soft">
              Your lessons and books are saved in your own account, and only you can open them.
              Photos are read once and deleted straight away. Back up your library to a file, or
              delete your account, whenever you like.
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
            {freeWeek && (
              <Link to={freeWeek} className={PRIMARY}>
                Start your free week
              </Link>
            )}
            <Link to="/book" className={freeWeek ? SECONDARY : PRIMARY}>
              Open a PDF book
            </Link>
            <Link to="/import" className={SECONDARY}>
              Upload a book page
            </Link>
            <Link to={'/sample'} className={SECONDARY}>
              Try the sample lesson
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-6 text-sm text-ink-soft">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="logo-mark h-5 w-7" />
            PlayChessBooks, GPL-3.0
          </span>
          <Link to="/games" className="hover:text-ink">
            Famous games
          </Link>
          <Link to="/openings" className="hover:text-ink">
            Openings
          </Link>
          <Link to="/chess-books" className="hover:text-ink">
            Chess books
          </Link>
          <Link to="/quiz" className="hover:text-ink">
            Book quiz
          </Link>
          <Link to="/pricing" className="hover:text-ink">
            Pricing
          </Link>
          <Link to="/about" className="hover:text-ink">
            About
          </Link>
          <Link to="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <Link to="/terms" className="hover:text-ink">
            Terms
          </Link>
          <Link to="/refunds" className="hover:text-ink">
            Refunds
          </Link>
          <a href={SOURCE} className="hover:text-ink">
            Source code
          </a>
        </div>
      </footer>
    </div>
  )
}
