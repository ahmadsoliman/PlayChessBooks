// SPDX-License-Identifier: GPL-3.0-or-later
// The landing page at / (PRD §23).
import { lazy, Suspense, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import {
  BILLING_ENABLED,
  CARD_NOTE,
  FREE_LESSONS,
  RETURNING_NOTE,
  startLabel,
  price,
  SAVED_PDFS,
  TRIAL_DAYS,
  useAccess,
  useLocalPrices,
  type LocalPrices,
} from '../../lib/billing'
import { openPaywall } from '../../lib/paywall'
import { SiteFooter } from '../SiteFooter'
import { StartFreeLink } from '../StartFreeLink'
import { Link, TopBar } from '../TopBar'
import { HeroDemo } from './HeroDemo'
import { LANDING_GAMES, LANDING_LISTS, SHELF } from './contentLinks'

// The feature demos are below the fold and bring the rules engine (the editor demo checks
// positions), so they load after the first screen.
const demos = () => import('./FeatureDemos')
const BookDemo = lazy(() => demos().then((m) => ({ default: m.BookDemo })))
const StudyDemo = lazy(() => demos().then((m) => ({ default: m.StudyDemo })))
const PlayDemo = lazy(() => demos().then((m) => ({ default: m.PlayDemo })))
const EditorDemo = lazy(() => demos().then((m) => ({ default: m.EditorDemo })))
const FamousGameDemo = lazy(() => demos().then((m) => ({ default: m.FamousGameDemo })))
const DEMO_SPACE = <div className="mx-auto aspect-square w-full max-w-[19rem]" />

const SOURCE = 'https://github.com/ahmadsoliman/PlayChessBooks'
const FOCUS = ''
const PRIMARY = `inline-flex items-center rounded-full bg-primary px-6 py-3 font-semibold text-on-primary shadow-lift hover:bg-primary-hover ${FOCUS}`
const SECONDARY = `inline-flex items-center rounded-full border border-line bg-surface px-6 py-3 font-semibold text-ink hover:border-ink-soft ${FOCUS}`
const QUIET = `font-semibold text-ink underline decoration-marker decoration-[3px] underline-offset-[5px] hover:decoration-ink ${FOCUS}`

const CARD =
  'block rounded-2xl border border-line bg-surface p-5 shadow-lift transition-colors hover:border-ink-soft'

const SIGN_UP = `/signup?next=${encodeURIComponent('/library')}`

const priceLine = (local: LocalPrices | null, returning: boolean) =>
  `${returning ? '' : `${TRIAL_DAYS} days free, then `}${price('month', local)} a month or ${price('year', local)} a year.`

/** Who the offers are for: 'signedOut' (sign up free, or start the free week after sign-up),
 * 'free' (signed in without the plan: the button opens the checkout), or null when there's
 * nothing to offer: billing is off (self-hosted copies), or the account already has access. */
type Offer = 'signedOut' | 'free' | null
function useOffer(): Offer {
  const auth = useAuth()
  const access = useAccess()
  if (!BILLING_ENABLED || auth.status === 'loading') return null
  if (auth.status !== 'signedIn') return 'signedOut'
  return access.status === 'ready' && !access.access.has_access ? 'free' : null
}

/** "Start your free week" ("Start again" for a reader who has had it): signed out, sign up first
 * (then the plan); signed in, the checkout opens over the page. The card line is under it, so
 * the card form is no surprise. */
function FreeWeekButton({ offer, className }: { offer: Exclude<Offer, null>; className: string }) {
  const access = useAccess()
  return offer === 'signedOut' ? (
    <Link to={`/signup?next=${encodeURIComponent('/pricing')}`} className={className}>
      Start your free week
    </Link>
  ) : (
    <button type="button" className={className} onClick={() => openPaywall('plan')}>
      {startLabel(access.status === 'ready' ? access.access : null)}
    </button>
  )
}

const FREE_LIST = [
  'Open as many PDF chess books as you like',
  'Analyze any position with Stockfish',
  'Play any position against the computer',
  'Set up a position, or read one from a photo',
  `Turn ${FREE_LESSONS} book pages into lessons, with Study mode`,
]
const PLAN_LIST = [
  'Turn pages from all your books into lessons',
  'Study them all with Guess the move',
  'Ask the AI coach why a move works, or why yours doesn’t',
  'Everything in the free account',
]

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
  const offer = useOffer()
  const signedIn = useAuth().status === 'signedIn'
  // The first button: "Start free", or "Open Library" for a signed-in reader.
  const startFirst = signedIn || offer === 'signedOut'
  // Prices only matter with the free-week offer; before Paddle answers, US dollars show.
  const local = useLocalPrices()
  const access = useAccess()
  const returning = offer === 'free' && access.status === 'ready' && access.access.free_week_used
  const PRICE_LINE = priceLine(local, returning)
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
              moves, and play the position out against the computer.
            </p>
            {offer === 'signedOut' ? (
              <>
                <div className="mt-8 flex flex-wrap gap-3">
                  <StartFreeLink className={PRIMARY} />
                  <Link to={'/sample'} className={SECONDARY}>
                    Try the sample lesson
                  </Link>
                </div>
                <p className="mt-5 max-w-[34rem] text-sm text-ink-soft" data-testid="landing-free">
                  <strong className="text-ink">Free, no card:</strong> open your PDFs, analyze and
                  play any position against the computer, and turn {FREE_LESSONS} pages into
                  lessons.
                </p>
                <p className="mt-2 max-w-[34rem] text-sm text-ink-soft" data-testid="landing-price">
                  Lessons from all your books and the AI coach: {PRICE_LINE} {CARD_NOTE}{' '}
                  <Link
                    to="/pricing"
                    className="font-semibold text-ink underline underline-offset-2"
                  >
                    See what’s free
                  </Link>
                </p>
              </>
            ) : (
              <>
                <div className="mt-8 flex flex-wrap gap-3">
                  {signedIn && <StartFreeLink className={PRIMARY} />}
                  <Link to={'/sample'} className={signedIn ? SECONDARY : PRIMARY}>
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
                  {offer === 'free'
                    ? `PDFs, analysis, play and set up are free on your account, with ${FREE_LESSONS} free lessons to try.`
                    : BILLING_ENABLED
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
            Pick one to turn it into a lesson, or just load its position to analyze or play it,
            free. Either way you check the board first. The PDF stays on your device unless you
            choose to keep it in your account, and books with their own text skip the slow reading
            step.
          </p>
          <p>
            Open as many books as you like: each one stays in your library with all its lessons. The
            PDF files of your latest {SAVED_PDFS} are saved in your account, and an older book opens
            again when you choose its PDF.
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

        <Feature title="Play it out against the computer" demo={<PlayDemo />} flip>
          <p>
            Take any position from the lesson and play it against Stockfish, with either side and at
            the strength you choose. It runs in your browser.
          </p>
          <p>
            Turn on the engine to see the evaluation bar and arrows for its two best moves, or leave
            it off and find the plan yourself. Free with any account, on any position.
          </p>
          <p>
            <Link to={'/sample?mode=play'} className={QUIET}>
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
            analysis or for a game against the computer. Free with any account.
          </p>
        </Feature>

        <Feature title="Start with a famous game" demo={<FamousGameDemo />} flip>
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
          {SHELF.map(([slug, title, author, lessons]) => (
            <Link key={slug} to={`/free-books/${slug}`} className={`${CARD} mt-8`}>
              <h3 className="font-book text-xl font-semibold">{title}, the whole book, free</h3>
              <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-soft">
                {author}’s classic, now out of copyright, as {lessons} lessons you play through on a
                board. Try the first ones now; a free account opens the rest.
              </p>
              <span className="mt-4 inline-block font-semibold text-ink">Open the book →</span>
            </Link>
          ))}
          <div className="mt-4 grid gap-4 md:grid-cols-3">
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

        {offer && (
          <section className="my-6 grid gap-5 md:grid-cols-2" aria-labelledby="free-week">
            <h2 id="free-week" className="sr-only">
              Free account and the plan
            </h2>
            <div className="flex flex-col rounded-3xl border border-line bg-surface p-7 shadow-lift sm:p-9">
              <h3 className="font-book text-3xl font-semibold tracking-tight">Free, for good.</h3>
              <p className="mt-2 text-ink-soft">Just an account. No card.</p>
              <ul className="mt-5 space-y-2">
                {FREE_LIST.map((f) => (
                  <li key={f} className="flex gap-3">
                    <span aria-hidden="true" className="font-semibold text-primary">
                      ✓
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-7">
                {offer === 'signedOut' ? (
                  <Link to={SIGN_UP} className={SECONDARY}>
                    Create a free account
                  </Link>
                ) : (
                  <Link to="/book" className={SECONDARY}>
                    Open a PDF book
                  </Link>
                )}
              </div>
            </div>
            <div className="flex flex-col rounded-3xl border-2 border-primary/60 bg-surface p-7 shadow-lift sm:p-9">
              <h3 className="font-book text-3xl font-semibold tracking-tight">
                Every book, every lesson.
              </h3>
              <p className="mt-2 text-ink-soft">{PRICE_LINE}</p>
              <ul className="mt-5 space-y-2">
                {PLAN_LIST.map((f) => (
                  <li key={f} className="flex gap-3">
                    <span aria-hidden="true" className="font-semibold text-primary">
                      ✓
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-7">
                <FreeWeekButton offer={offer} className={PRIMARY} />
                <p className="mt-2 text-sm text-ink-soft" data-testid="free-week-card-note">
                  {returning ? RETURNING_NOTE : CARD_NOTE}
                </p>
              </div>
            </div>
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
            <p className="mt-4 max-w-prose leading-relaxed text-ink-soft">
              There is no chatbot: you can’t chat with an AI in PlayChessBooks. It’s a board and a
              chess engine for the books you own.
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
            {startFirst && <StartFreeLink className={PRIMARY} />}
            <Link to="/book" className={startFirst ? SECONDARY : PRIMARY}>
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

      <SiteFooter />
    </div>
  )
}
