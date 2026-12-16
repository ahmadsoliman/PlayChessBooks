// SPDX-License-Identifier: GPL-3.0-or-later
// "Confirm your email": where a new email account waits for its link (/check-email). Says where
// the link went, sends it again (with a wait in between), opens the reader's webmail when we
// know it, and helps when the email doesn't come. Also covers an address that is already
// confirmed: signed in here (the link was opened in another tab), or sign-up found an account.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { authMode, resendConfirmation, useAuth } from '../lib/auth'
import {
  clearPendingEmail,
  mailAppFor,
  pendingEmail,
  RESEND_COOLDOWN_S,
  rememberPendingEmail,
  secondsLeft,
  waitFromError,
} from '../lib/checkEmail'
import { navigate } from '../lib/router'
import { TURNSTILE_SITE_KEY } from '../lib/turnstile'
import { INPUT, PRIMARY, Shell, TEXT_BUTTON } from './AuthScreen'
import { Turnstile } from './Turnstile'

const SECONDARY =
  'inline-flex w-full items-center justify-center gap-2 rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-ink hover:bg-hover disabled:opacity-60'

/** An envelope on a highlighter dot, or a check mark once confirmed. */
function Badge({ done = false }: { done?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-marker text-on-marker shadow-lift"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-7 w-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {done ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
            <path d="M3.8 7l8.2 6 8.2-6" />
          </>
        )}
      </svg>
    </div>
  )
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-lift">{children}</div>
  )
}

/** Remembers the address for the sign-in or sign-up form, then goes there. */
function goTo(path: string, email: string | null) {
  if (email) rememberPendingEmail(email, pendingEmail()?.sentAt ?? null)
  navigate(path)
}

export function CheckEmailScreen() {
  const auth = useAuth()
  const [pending, setPending] = useState(pendingEmail)
  const email = pending?.email ?? null

  // Opened the link in another tab of this browser: this one is signed in now too.
  if (auth.status === 'signedIn') return <Confirmed email={auth.account.email ?? email} />
  if (pending?.existing) return <AlreadyHaveAccount email={pending.email} />
  if (!email) return <AskForEmail onEmail={(e) => setPending({ email: e, sentAt: null })} />
  return <WaitingForLink pending={pending!} onChange={setPending} />
}

function Confirmed({ email }: { email: string | null }) {
  useEffect(() => clearPendingEmail(), [])
  return (
    <Shell title="Your email is confirmed" badge={<Badge done />}>
      <p className="mt-3 leading-relaxed text-ink-soft">
        {email ? (
          <>
            <strong className="font-semibold text-ink">{email}</strong> is confirmed and you’re
            signed in.
          </>
        ) : (
          'You’re signed in.'
        )}{' '}
        Your lessons and books will be saved in your account.
      </p>
      <button
        type="button"
        className={`${PRIMARY} mt-6`}
        onClick={() => navigate('/library', true)}
      >
        Open your library
      </button>
    </Shell>
  )
}

function AlreadyHaveAccount({ email }: { email: string }) {
  return (
    <Shell title="You already have an account" badge={<Badge done />}>
      <p className="mt-3 leading-relaxed text-ink-soft">
        <strong className="font-semibold text-ink">{email}</strong> already has a confirmed account,
        so there is nothing to confirm and we didn’t send an email. Sign in instead.
      </p>
      <div className="mt-6 space-y-3">
        <button type="button" className={PRIMARY} onClick={() => goTo('/login', email)}>
          Sign in
        </button>
        <button
          type="button"
          className={SECONDARY}
          onClick={() => goTo('/login?with=forgot', email)}
        >
          Forgot your password?
        </button>
      </div>
      <button
        type="button"
        className={`${TEXT_BUTTON} mt-6`}
        onClick={() => {
          clearPendingEmail()
          navigate('/signup')
        }}
      >
        Use a different email
      </button>
    </Shell>
  )
}

/** /check-email opened without an address (a new tab, or the tab was closed): ask for it. */
function AskForEmail({ onEmail }: { onEmail: (email: string) => void }) {
  const [value, setValue] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (!v) return
    rememberPendingEmail(v, null)
    onEmail(v)
  }
  return (
    <Shell title="Confirm your email" badge={<Badge />}>
      <p className="mt-3 leading-relaxed text-ink-soft">
        New accounts are confirmed with a link we email you. Which address did you sign up with?
      </p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Email</span>
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={INPUT}
          />
        </label>
        <button type="submit" className={PRIMARY}>
          Continue
        </button>
      </form>
      <button type="button" className={`${TEXT_BUTTON} mt-6`} onClick={() => navigate('/login')}>
        Already confirmed? Sign in
      </button>
    </Shell>
  )
}

function WaitingForLink({
  pending,
  onChange,
}: {
  pending: { email: string; sentAt: number | null }
  onChange: (p: { email: string; sentAt: number | null; existing?: boolean }) => void
}) {
  const { email, sentAt } = pending
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [captchaRound, setCaptchaRound] = useState(0)
  const [confirmed, setConfirmed] = useState(false)
  const wait = secondsLeft(sentAt, now)
  const app = mailAppFor(email)
  const needsCaptcha = Boolean(TURNSTILE_SITE_KEY) && authMode === 'supabase'

  useEffect(() => {
    if (wait <= 0) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [wait])

  const resend = async () => {
    setError(null)
    setNotice(null)
    if (needsCaptcha && !captcha) {
      setError('Please complete the check above first.')
      return
    }
    setBusy(true)
    try {
      const result = await resendConfirmation(email, captcha ?? undefined)
      if (result === 'confirmed') {
        setConfirmed(true)
        return
      }
      const at = Date.now()
      rememberPendingEmail(email, at)
      onChange({ email, sentAt: at })
      setNow(at)
      setNotice('We sent a new link. Use the newest email: older links stop working.')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong.'
      const asked = waitFromError(message)
      if (asked) {
        // Supabase counts from its own last email: wait as long as it says.
        const at = Date.now() - (RESEND_COOLDOWN_S - asked) * 1000
        rememberPendingEmail(email, at)
        onChange({ email, sentAt: at })
        setNow(Date.now())
      } else setError(message)
    } finally {
      setBusy(false)
      if (needsCaptcha) setCaptchaRound((n) => n + 1)
    }
  }

  if (confirmed) {
    return (
      <Shell title="Already confirmed" badge={<Badge done />}>
        <p className="mt-3 leading-relaxed text-ink-soft">
          <strong className="font-semibold text-ink">{email}</strong> is already confirmed. Sign in
          to open your library.
        </p>
        <button type="button" className={`${PRIMARY} mt-6`} onClick={() => goTo('/login', email)}>
          Sign in
        </button>
      </Shell>
    )
  }

  return (
    <Shell title="Confirm your email" badge={<Badge />}>
      <p className="mt-3 leading-relaxed text-ink-soft">
        {sentAt === null
          ? 'Your account isn’t confirmed yet. We sent a link to '
          : 'We sent a link to '}
        <strong className="font-semibold break-all text-ink" data-testid="pending-email">
          {email}
        </strong>
        . Open it to finish creating your account. It works on any device.
      </p>

      <div className="mt-6 space-y-3">
        {app && (
          <a
            href={app.url}
            target="_blank"
            rel="noopener noreferrer"
            className={`${PRIMARY} block text-center`}
          >
            Open {app.name}
          </a>
        )}
        {authMode === 'supabase' && <Turnstile onToken={setCaptcha} resetKey={captchaRound} />}
        <button
          type="button"
          className={app ? SECONDARY : PRIMARY}
          disabled={busy || wait > 0}
          onClick={resend}
        >
          {busy
            ? 'Sending…'
            : wait > 0
              ? `Send the link again in ${wait} s`
              : sentAt === null
                ? 'Send the link again'
                : 'Didn’t get it? Send it again'}
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <p
          role="status"
          aria-live="polite"
          className={notice ? 'text-sm text-ink-soft' : 'sr-only'}
        >
          {notice}
        </p>
      </div>

      <Panel>
        <h2 className="text-sm font-semibold">Can’t find the email?</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-soft">
          <li>It can take a minute or two to arrive.</li>
          <li>
            Look in <strong className="font-medium text-ink">Spam</strong> or{' '}
            <strong className="font-medium text-ink">Junk</strong>, and in Gmail’s Promotions tab.
            If it’s there, mark it “Not spam” so the next one arrives.
          </li>
          <li>
            Search your mail for <span className="font-medium text-ink">PlayChessBooks</span>. It
            comes from no-reply@playchessbooks.site.
          </li>
          <li>Check the address above for a typo.</li>
        </ul>
      </Panel>

      <div className="mt-6 flex flex-col items-start gap-2">
        <button type="button" className={TEXT_BUTTON} onClick={() => goTo('/signup', email)}>
          Wrong address? Sign up with a different email
        </button>
        <button type="button" className={TEXT_BUTTON} onClick={() => goTo('/login', email)}>
          Already confirmed? Sign in
        </button>
      </div>
    </Shell>
  )
}
