// SPDX-License-Identifier: GPL-3.0-or-later
// Sign in, create an account, reset a forgotten password, and set a new one from the reset
// email. Shown in place of any screen that needs an account, so the address stays and the
// screen opens once the user is in.
import { useState, type FormEvent, type ReactNode } from 'react'
import { navigate } from '../lib/router'
import {
  authMode,
  CHECK_EMAIL_PATH,
  NOT_CONFIRMED,
  sendPasswordReset,
  sendSignInLink,
  setNewPassword,
  signIn,
  signUp,
} from '../lib/auth'
import { Link, TopBar } from './TopBar'
import { TURNSTILE_SITE_KEY } from '../lib/turnstile'
import { Turnstile } from './Turnstile'
import { GoogleButton, OrDivider } from './GoogleButton'
import { clearPendingEmail, pendingEmail, rememberPendingEmail } from '../lib/checkEmail'
import { HEARD_OPTIONS, readSource, setHeard } from '../lib/signupSource'

type Mode = 'signIn' | 'signUp' | 'forgot' | 'magic'

/** "Where did you hear about PlayChessBooks?": optional, saved with the new account's
 * signup_source (lib/signupSource.ts), whether it is made with Google or by email. */
function HeardQuestion() {
  const [answer, setAnswer] = useState(() => readSource()?.heard ?? '')
  return (
    <label className="mt-6 block">
      <span className="mb-1 block text-sm font-medium">
        Where did you hear about PlayChessBooks?{' '}
        <span className="font-normal text-ink-faint">(optional)</span>
      </span>
      <select
        name="heard"
        value={answer}
        onChange={(e) => {
          setAnswer(e.target.value)
          setHeard(e.target.value || null)
        }}
        className={INPUT}
      >
        <option value="">Choose one</option>
        {HEARD_OPTIONS.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Where to go once signed in: `?next=` on /login and /signup, else the screen that asked. */
function nextPath(): string {
  const { pathname, search } = window.location
  if (/^\/(login|signup|auth\/confirm|reset-password)\/?$/.test(pathname))
    return new URLSearchParams(search).get('next') ?? '/library'
  return pathname + search
}

export const INPUT =
  'w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-base text-ink placeholder:text-ink-faint focus:border-line-strong'
export const PRIMARY =
  'w-full rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-lift hover:bg-primary-hover disabled:opacity-60'
export const TEXT_BUTTON = 'text-sm font-medium text-link underline-offset-2 hover:underline'
const MIN_PASSWORD = 8

const TITLES: Record<Mode, string> = {
  signIn: 'Sign in',
  signUp: 'Create your account',
  forgot: 'Reset your password',
  magic: 'Sign in with an email link',
}

export function Shell({
  title,
  badge,
  children,
}: {
  title: string
  /** A picture above the title (the confirm-email page's envelope). */
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-sm px-4 pt-10 pb-12 sm:px-5">
        {badge}
        <h1 className="font-book text-3xl font-semibold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  )
}

export function AuthScreen({
  initial = 'signIn',
  problem = null,
}: {
  initial?: Mode
  /** Shown as an error from the start, e.g. why a reset link didn't work. */
  problem?: string | null
}) {
  const [mode, setMode] = useState<Mode>(initial)
  // Back from the confirm-email page: keep the address they used there.
  const [email, setEmail] = useState(() => pendingEmail()?.email ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(problem)
  const [notice, setNotice] = useState<string | null>(null)
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [captchaRound, setCaptchaRound] = useState(0)

  if (authMode === 'unconfigured') {
    return (
      <Shell title="Accounts aren’t set up">
        <p className="mt-4 leading-relaxed text-ink-soft">
          This copy of PlayChessBooks was built without a Supabase project, so nobody can sign in.
          Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and build it again (see the
          README).
        </p>
      </Shell>
    )
  }

  const go = (m: Mode) => {
    setMode(m)
    setError(null)
    setNotice(null)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    if (mode === 'signUp' && password.length < MIN_PASSWORD) {
      setError(`Please use at least ${MIN_PASSWORD} characters for your password.`)
      return
    }
    const needsCaptcha = Boolean(TURNSTILE_SITE_KEY) && authMode === 'supabase'
    if (needsCaptcha && !captcha) {
      setError('Please complete the check above first.')
      return
    }
    const token = captcha ?? undefined
    setBusy(true)
    try {
      if (mode === 'signIn') {
        try {
          await signIn(email.trim(), password, token)
          clearPendingEmail()
        } catch (err) {
          // Not confirmed yet: the confirm-email page can send the link again.
          if (err instanceof Error && err.message === NOT_CONFIRMED) {
            rememberPendingEmail(email.trim(), null)
            navigate(CHECK_EMAIL_PATH)
            return
          }
          throw err
        }
      } else if (mode === 'signUp') {
        const result = await signUp(email.trim(), password, token)
        if (result !== 'signedIn') {
          if (result === 'existing') rememberPendingEmail(email.trim(), null, true)
          else rememberPendingEmail(email.trim(), Date.now())
          navigate(CHECK_EMAIL_PATH)
        } else clearPendingEmail()
      } else if (mode === 'magic') {
        await sendSignInLink(email.trim(), token)
        setNotice(
          `If there is an account for ${email.trim()}, we sent it a link that signs you in. ` +
            'It works on any device and only once.',
        )
      } else {
        await sendPasswordReset(email.trim(), token)
        setNotice(
          'If there is an account with this email, we sent it a link to reset the password.',
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
      // Each check works once: get a fresh one for the next try.
      if (needsCaptcha) setCaptchaRound((n) => n + 1)
    }
  }

  return (
    <Shell title={TITLES[mode]}>
      <p className="mt-2 text-ink-soft">
        {mode === 'signUp'
          ? 'Your lessons and books are saved in your account, on every device you sign in on.'
          : mode === 'forgot'
            ? 'We’ll email you a link to choose a new password.'
            : mode === 'magic'
              ? 'No password needed: we’ll email you a link that signs you in.'
              : 'Sign in to open your library, read pages and study your lessons.'}
      </p>
      {mode === 'signUp' && <HeardQuestion />}
      {mode !== 'forgot' && (
        <div className="mt-6">
          <GoogleButton next={nextPath()} onError={setError} />
          {mode !== 'signUp' && (
            <p className="mt-2 text-xs text-ink-faint">
              New with Google? Continuing creates your account and means you agree to the{' '}
              <Link to="/terms" className="underline">
                terms
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="underline">
                privacy policy
              </Link>
              .
            </p>
          )}
          <OrDivider />
        </div>
      )}
      {/* name, id, autocomplete and a real form (method/action, never sent: submit is handled
          here) let password managers offer and save the login. */}
      <form
        className={`${mode === 'forgot' ? 'mt-6' : ''} space-y-4`}
        onSubmit={submit}
        method="post"
        action="/login"
        name={mode === 'signUp' ? 'signup' : 'login'}
      >
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Email</span>
          <input
            type="email"
            id="email"
            name="email"
            required
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={INPUT}
          />
        </label>
        {mode !== 'forgot' && mode !== 'magic' && (
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Password</span>
            <input
              type="password"
              id="password"
              name="password"
              required
              minLength={mode === 'signUp' ? MIN_PASSWORD : undefined}
              autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={INPUT}
            />
          </label>
        )}
        {authMode === 'supabase' && <Turnstile onToken={setCaptcha} resetKey={captchaRound} />}
        {mode === 'signUp' && (
          <p className="text-sm text-ink-soft">
            By creating an account (with Google or email) you agree to the{' '}
            <Link to="/terms" className="text-link underline">
              terms
            </Link>{' '}
            and the{' '}
            <Link to="/privacy" className="text-link underline">
              privacy policy
            </Link>
            .
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl border border-line bg-surface px-4 py-3 text-sm">
            {notice}
          </p>
        )}
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy
            ? 'Please wait…'
            : mode === 'signIn'
              ? 'Sign in'
              : mode === 'signUp'
                ? 'Create account'
                : mode === 'magic'
                  ? 'Email me a sign-in link'
                  : 'Send reset link'}
        </button>
      </form>
      <div className="mt-6 flex flex-col items-start gap-2">
        {mode !== 'signUp' && (
          <button type="button" className={TEXT_BUTTON} onClick={() => go('signUp')}>
            New here? Create an account
          </button>
        )}
        {mode !== 'signIn' && (
          <button type="button" className={TEXT_BUTTON} onClick={() => go('signIn')}>
            {mode === 'magic' ? 'Sign in with your password' : 'Already have an account? Sign in'}
          </button>
        )}
        {mode === 'signIn' && (
          <button type="button" className={TEXT_BUTTON} onClick={() => go('magic')}>
            Email me a sign-in link instead
          </button>
        )}
        {(mode === 'signIn' || mode === 'magic') && (
          <button type="button" className={TEXT_BUTTON} onClick={() => go('forgot')}>
            Forgot your password?
          </button>
        )}
      </div>
    </Shell>
  )
}

/** Opened from the password-reset email (or /reset-password while signed in). Saving it opens
 * the library. */
export function NewPasswordScreen({ invited = false }: { invited?: boolean }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < MIN_PASSWORD) {
      setError(`Please use at least ${MIN_PASSWORD} characters for your password.`)
      return
    }
    if (again !== password) {
      setError('The two passwords don’t match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await setNewPassword(password)
      navigate('/library', true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell title={invited ? 'Welcome! Choose your password' : 'Choose a new password'}>
      <form className="mt-6 space-y-4" onSubmit={submit} method="post" action="/login">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">New password</span>
          <input
            type="password"
            id="new-password"
            name="new-password"
            required
            minLength={MIN_PASSWORD}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={INPUT}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">New password again</span>
          <input
            type="password"
            id="new-password-again"
            name="new-password-again"
            required
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            className={INPUT}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? 'Please wait…' : 'Save password'}
        </button>
      </form>
    </Shell>
  )
}
