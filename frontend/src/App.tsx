// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { LandingScreen } from './components/landing/LandingScreen'
import { OfflineNotice } from './components/OfflineNotice'
import { resetLinkProblem, safeNext, useAuth } from './lib/auth'
import { BILLING_ENABLED } from './lib/billing'
import { setHead } from './lib/head'
import { routeHead } from './lib/pageMeta'
import { isPublic, navigate, parseRoute, useRoute, type Route } from './lib/router'
import { dropOtherStaticCopy, dropStaticCopy } from './lib/staticCopy'

// Each screen is its own chunk, so the landing page doesn't load the editor, the lesson
// screen or the library code.
const WelcomeDialog = lazy(() =>
  import('./components/billing/WelcomeDialog').then((m) => ({ default: m.WelcomeDialog })),
)
const AboutScreen = lazy(() =>
  import('./components/AboutScreen').then((m) => ({ default: m.AboutScreen })),
)
const BoardScreen = lazy(() =>
  import('./components/editor/BoardScreen').then((m) => ({ default: m.BoardScreen })),
)
const ImportScreen = lazy(() =>
  import('./components/import/ImportScreen').then((m) => ({ default: m.ImportScreen })),
)
const ReviewScreen = lazy(() =>
  import('./components/import/ReviewScreen').then((m) => ({ default: m.ReviewScreen })),
)
const PuzzleScreen = lazy(() =>
  import('./components/puzzle/PuzzleScreen').then((m) => ({ default: m.PuzzleScreen })),
)
const BookScreen = lazy(() =>
  import('./components/book/BookScreen').then((m) => ({ default: m.BookScreen })),
)
const LessonRoute = lazy(() =>
  import('./components/LessonRoute').then((m) => ({ default: m.LessonRoute })),
)
const MoveReviewScreen = lazy(() =>
  import('./components/review/MoveReviewScreen').then((m) => ({ default: m.MoveReviewScreen })),
)
const BoardRoute = lazy(() =>
  import('./components/LessonRoute').then((m) => ({ default: m.BoardRoute })),
)
const AuthScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.AuthScreen })),
)
const CheckEmailScreen = lazy(() =>
  import('./components/CheckEmailScreen').then((m) => ({ default: m.CheckEmailScreen })),
)
const NewPasswordScreen = lazy(() =>
  import('./components/AuthScreen').then((m) => ({ default: m.NewPasswordScreen })),
)
const AccountScreen = lazy(() =>
  import('./components/AccountScreen').then((m) => ({ default: m.AccountScreen })),
)
const PrivacyScreen = lazy(() =>
  import('./components/LegalScreen').then((m) => ({ default: m.PrivacyScreen })),
)
const RefundScreen = lazy(() =>
  import('./components/LegalScreen').then((m) => ({ default: m.RefundScreen })),
)
const TermsScreen = lazy(() =>
  import('./components/LegalScreen').then((m) => ({ default: m.TermsScreen })),
)
const SharedGroupScreen = lazy(() =>
  import('./components/library/SharedGroupScreen').then((m) => ({ default: m.SharedGroupScreen })),
)
const LibraryScreen = lazy(() =>
  import('./components/library/LibraryScreen').then((m) => ({ default: m.LibraryScreen })),
)

const PricingScreen = lazy(() =>
  import('./components/billing/PricingScreen').then((m) => ({ default: m.PricingScreen })),
)
const PaywallDialog = lazy(() =>
  import('./components/billing/PaywallDialog').then((m) => ({ default: m.PaywallDialog })),
)

const content = () => import('./components/content/ContentRoutes')
const ContentRoute = lazy(() => content().then((m) => ({ default: m.ContentRoute })))

// The public sample lesson's id (lib/unsaved.ts), written out so this file doesn't load the
// lesson code.
const SAMPLE_ID = 'sample'

const BLANK = <div className="min-h-dvh bg-canvas" />

export default function App() {
  const route = useRoute()
  const auth = useAuth()
  const signedIn = auth.status === 'signedIn'
  // Signed in on /login (or /signup): go on to `?next=`, else the library.
  useEffect(() => {
    if (signedIn && route.name === 'login')
      navigate(safeNext(new URLSearchParams(window.location.search).get('next')), true)
  }, [signedIn, route.name])

  // Title, description, canonical link and robots rule for this screen (content pages set
  // their own).
  const path = window.location.pathname
  useEffect(() => {
    const head = routeHead(parseRoute(path), path)
    if (head) setHead(head)
  }, [path])
  // Moved on before the first page was drawn: its static copy must not hide the next one.
  useLayoutEffect(dropOtherStaticCopy, [path])

  let screen = <Screen route={route} />
  if (auth.status === 'recovery') screen = <NewPasswordScreen invited={auth.invited} />
  // The password-reset email's link: the new-password form once the link has signed the user
  // in (lib/auth.ts), else a fresh link to ask for.
  else if (route.name === 'resetPassword') {
    if (auth.status === 'loading') screen = BLANK
    else if (signedIn) screen = <NewPasswordScreen />
    else screen = <AuthScreen key="reset" initial="forgot" problem={resetLinkProblem()} />
  }
  // The other account emails' links (lib/auth.ts opens them, then moves on to the library).
  else if (route.name === 'confirm') {
    if (auth.status === 'signedOut')
      screen = <AuthScreen key="confirm" initial="magic" problem={resetLinkProblem()} />
    else screen = BLANK
  } else if (route.name === 'checkEmail')
    screen = auth.status === 'loading' ? BLANK : <CheckEmailScreen />
  else if (route.name === 'login')
    screen = signedIn ? BLANK : <AuthScreen initial={route.signUp ? 'signUp' : loginMode()} />
  // Screens that need an account wait for the saved session, then ask to sign in in place, so
  // the address (a lesson, a book page, a share link) opens once the user is in.
  else if (!isPublic(route)) {
    if (auth.status === 'loading') screen = BLANK
    else if (!signedIn) screen = <AuthScreen key="auth" />
    // Every screen is open to a signed-in account. Without the plan, what it adds (new lessons
    // after the free ones, Study mode, the coach) shows a lock and opens the offer
    // (lib/paywall.ts); the database and the API refuse it too.
  }
  return (
    <>
      <div key={screenKey(route)} className="screen">
        <Suspense fallback={BLANK}>
          {screen}
          <PrerenderedDone />
        </Suspense>
      </div>
      {signedIn && <OfflineNotice />}
      {signedIn && BILLING_ENABLED && (
        <Suspense fallback={null}>
          <WelcomeDialog />
          <PaywallDialog />
        </Suspense>
      )}
    </>
  )
}

/** Removes the build's static copy of the page (scripts/prerender.mjs) once the app's own screen
 * is on show: inside the screen's Suspense, so a screen still loading, or whose code fails to load,
 * keeps the copy up. */
function PrerenderedDone() {
  useLayoutEffect(dropStaticCopy, [])
  return null
}

/** `/login?with=link` (linked from the emails) opens the sign-in-link form, `?with=forgot` the
 * password reset. */
function loginMode() {
  const using = new URLSearchParams(window.location.search).get('with')
  return using === 'link' ? 'magic' : using === 'forgot' ? 'forgot' : 'signIn'
}

function Screen({ route }: { route: Route }) {
  if (route.name === 'import') return <ImportScreen />
  if (route.name === 'review') return <ReviewScreen />
  if (route.name === 'puzzle') return <PuzzleScreen />
  if (route.name === 'book') return <BookScreen key={route.id ?? ''} id={route.id} />
  if (route.name === 'about') return <AboutScreen />
  if (route.name === 'account') return <AccountScreen />
  if (route.name === 'pricing') return <PricingScreen />
  if (route.name === 'gamePlay') return <LessonRoute key={route.slug} id={`game-${route.slug}`} />
  if (route.name === 'freeLesson') {
    const id = `free-${route.slug}/${route.lesson}`
    return <LessonRoute key={id} id={id} mode="study" />
  }
  if (
    route.name === 'games' ||
    route.name === 'game' ||
    route.name === 'openings' ||
    route.name === 'opening' ||
    route.name === 'books' ||
    route.name === 'chessBook' ||
    route.name === 'bestBooks' ||
    route.name === 'freeBooks' ||
    route.name === 'freeBook' ||
    route.name === 'quiz' ||
    route.name === 'quizResult'
  )
    return <ContentRoute route={route} />
  if (route.name === 'privacy') return <PrivacyScreen />
  if (route.name === 'terms') return <TermsScreen />
  if (route.name === 'refunds') return <RefundScreen />
  if (route.name === 'board') return <BoardScreen />
  if (route.name === 'lesson') return <LessonRoute key={route.id} id={route.id} />
  if (route.name === 'movesReview') return <MoveReviewScreen key={route.id} id={route.id} />
  if (route.name === 'sample') return <LessonRoute key={SAMPLE_ID} id={SAMPLE_ID} />
  if (route.name === 'library') return <LibraryScreen />
  if (route.name === 'sharedGroup') return <SharedGroupScreen />
  if (route.name === 'analysis') return <BoardRoute mode="explore" />
  if (route.name === 'play') return <BoardRoute mode="play" />
  return <LandingScreen />
}

/** A new screen (and its entry animation) per page; lessons and content pages per item. */
function screenKey(route: Route): string {
  if (route.name === 'lesson') return `lesson:${route.id}`
  if (route.name === 'freeLesson') return `freeLesson:${route.slug}/${route.lesson}`
  if ('slug' in route) return `${route.name}:${route.slug}`
  return route.name
}
