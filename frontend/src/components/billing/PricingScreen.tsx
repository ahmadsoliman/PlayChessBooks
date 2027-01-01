// SPDX-License-Identifier: GPL-3.0-or-later
// /pricing: what is free, the one plan, how the free week works, and the usual questions.
// Public.
import { useEffect, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import {
  BILLING_ENABLED,
  FREE_FEATURES,
  FREE_LESSONS,
  isSubscribed,
  openPaymentLink,
  REFUND_DAYS,
  TRIAL_DAYS,
  useAccess,
  useWelcome,
} from '../../lib/billing'
import { navigate } from '../../lib/router'
import { Link, TopBar } from '../TopBar'
import { PlanCard } from './PlanCard'

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'What is free?',
    a: `Everything except making lessons and the AI coach. With a free account (no card) you can open your PDF books, analyze any position with the engine, play it against the computer and set up positions, for as long as you like. You can also turn ${FREE_LESSONS} pages into lessons, with Study mode, to see how it works on your own books.`,
  },
  {
    q: 'How does the free week work?',
    a: `A card is required: you enter it at checkout, and you get the whole plan for ${TRIAL_DAYS} days, with the same limits: new lessons, Study mode on all of them and the AI coach. We email you two days before the week ends. Cancel before day ${TRIAL_DAYS} and you pay nothing. There is one free week per person: if you come back later, the plan starts with a payment on the day.`,
  },
  {
    q: 'How do I cancel?',
    a: (
      <>
        Any time, in <Link to="/account">your account</Link> under Plan and billing. You keep access
        until the end of the period you paid for.
      </>
    ),
  },
  {
    q: 'What happens to my lessons if I stop paying?',
    a: 'They stay in your account, and the free features stay open: you can still open your books and lessons, explore and play them against the computer, download them as PGN or a backup, or delete your account. Making new lessons, Study mode and the coach come back when you start again.',
  },
  {
    q: 'Which books can I use?',
    a: 'Your own: photos of the pages, or a PDF you own. The app reads the moves, diagrams and the author’s notes into lessons that only you can see.',
  },
  {
    q: 'Is there an AI chatbot?',
    a: 'No. There is no chatbot, and you can’t chat with an AI or type questions to one. You study on a chess board with a chess engine. An AI model only reads the moves printed on your pages, and writes short explanations of a move or position when you press a button.',
  },
  {
    q: 'Can I get my money back?',
    a: (
      <>
        Yes: ask within {REFUND_DAYS} days of a payment for a full refund, no questions asked. See
        the <Link to="/refunds">refund policy</Link>.
      </>
    ),
  },
  {
    q: 'Who handles the payment?',
    a: 'Our online reseller Paddle.com is the Merchant of Record for all our orders: it takes the payment, handles tax and receipts, and answers payment questions. We never see your card number. Prices include tax.',
  },
]

export function PricingScreen() {
  // Paddle's payment links land here ("Default payment link" in Paddle): ?_ptxn=txn_…
  useEffect(() => void openPaymentLink().catch(() => undefined), [])
  // An account that already has a plan has nothing to buy here: its plan is on the account
  // page. A payment link (?_ptxn=, e.g. to fix a failed renewal) and a checkout that is just
  // finishing stay.
  const signedIn = useAuth().status === 'signedIn'
  const access = useAccess()
  const welcome = useWelcome()
  const subscribed =
    BILLING_ENABLED &&
    signedIn &&
    welcome === null &&
    access.status === 'ready' &&
    isSubscribed(access.access) &&
    !new URLSearchParams(location.search).has('_ptxn')
  useEffect(() => {
    if (subscribed) navigate('/account', true)
  }, [subscribed])
  if (subscribed) return null
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-5xl px-4 pt-10 pb-16 sm:px-5">
        <div className="grid items-start gap-10 md:grid-cols-[1fr_minmax(0,26rem)]">
          <section>
            <h1 className="font-book text-4xl font-semibold tracking-tight sm:text-5xl">
              Free to start. One plan for every book you own.
            </h1>
            <p className="mt-4 max-w-prose text-lg leading-relaxed text-ink-soft">
              Open a PDF or photograph a page, and PlayChessBooks turns it into a lesson you can
              play through: guess the author’s moves, try your own ideas, and check them with the
              engine.
            </p>
            <div
              className="mt-6 rounded-2xl border border-line bg-surface p-5"
              data-testid="free-plan"
            >
              <h2 className="font-semibold text-ink">Free with an account, no card</h2>
              <ul className="mt-3 space-y-2">
                {FREE_FEATURES.map((f) => (
                  <li key={f} className="flex gap-3 text-ink">
                    <span aria-hidden="true" className="mt-0.5 font-semibold text-primary">
                      ✓
                    </span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-4 text-sm text-ink-soft">
              PlayChessBooks is open source and run by one person. Your subscription pays for the
              page reading, the coach and the servers.
            </p>
            <Link
              to="/sample"
              className="mt-6 inline-block rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-hover"
            >
              Try a sample lesson first
            </Link>
          </section>
          <PlanCard access={signedIn && access.status === 'ready' ? access.access : null} />
        </div>

        <section className="mt-16 max-w-3xl">
          <h2 className="font-book text-2xl font-semibold">Questions</h2>
          <dl className="mt-4 divide-y divide-line-soft border-y border-line-soft">
            {FAQ.map(({ q, a }) => (
              <div key={q} className="py-4">
                <dt className="font-medium text-ink">{q}</dt>
                <dd className="mt-1 leading-relaxed text-ink-soft [&_a]:text-link [&_a]:underline">
                  {a}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-ink-soft [&_a]:text-link [&_a]:underline">
            <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy</Link> ·{' '}
            <Link to="/refunds">Refunds</Link>
          </p>
        </section>
      </main>
    </div>
  )
}
