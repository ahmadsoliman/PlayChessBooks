// SPDX-License-Identifier: GPL-3.0-or-later
// Account settings: profile, how to sign in, the plan, this device's preferences, and the
// reader's data (export, delete). Stays open to accounts without access (lib/billing.ts).
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import {
  changeEmail,
  changePassword,
  connectGoogle,
  deleteAccount,
  disconnectGoogle,
  setDisplayName,
  signOut,
  signOutEverywhere,
  useAuth,
  type Account,
} from '../lib/auth'
import {
  BILLING_ENABLED,
  cancelSubscription,
  describeAccess,
  keepPlan,
  longDate,
  openBillingPortal,
  per,
  price,
  RETURNING_NOTE,
  startLabel,
  useAccess,
  useLocalPrices,
  CARD_NOTE,
} from '../lib/billing'
import { openPaywall } from '../lib/paywall'
import { exportAll } from '../lib/library'
import { setMovePreviewOn, useMovePreviewOn } from '../lib/movePreview'
import { navigate } from '../lib/router'
import { onSoundChange, setSoundOn, soundOn } from '../lib/sound'
import { setTheme, useTheme } from '../lib/theme'
import { RepeatTrialNotice } from './billing/RepeatTrialNotice'
import { GoogleMark } from './GoogleButton'
import { Link, TopBar } from './TopBar'
import { initials } from '../lib/initials'
import { clearStudy, GOALS, goalOf, isHidden } from '../lib/study'
import { useStudy } from '../store/studyStore'
import { useStudyRecord } from '../hooks/useStudyRecord'

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-hover disabled:opacity-60'
const PRIMARY =
  'rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60'
const DANGER =
  'rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-surface hover:bg-red-800 disabled:opacity-60'
const INPUT =
  'w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-base text-ink placeholder:text-ink-faint'
const CONFIRM = 'delete'
const MIN_PASSWORD = 8

const message = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong. Please try again.'

function Card({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <h2 id={id} className="font-book text-xl font-semibold">
        {title}
      </h2>
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  )
}

/** A result line under a form: `ok` is a status, otherwise an alert. */
function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  if (!note) return null
  return note.ok ? (
    <p role="status" className="text-sm text-ink-soft">
      {note.text}
    </p>
  ) : (
    <p role="alert" className="text-sm text-red-700">
      {note.text}
    </p>
  )
}

type NoteState = { ok: boolean; text: string } | null

/** Runs `work`, showing busy and the outcome. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<NoteState>(null)
  const run = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    setNote(null)
    try {
      await work()
      if (done) setNote({ ok: true, text: done })
    } catch (err) {
      setNote({ ok: false, text: message(err) })
    } finally {
      setBusy(false)
    }
  }
  return { busy, note, run }
}

function Profile({ account }: { account: Account }) {
  const [name, setName] = useState(account.name ?? '')
  const { busy, note, run } = useAction()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(() => setDisplayName(name), 'Saved.')
  }
  return (
    <Card title="Profile" id="profile">
      <div className="flex items-center gap-4">
        <span
          aria-hidden="true"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-primary font-book text-xl font-semibold text-on-primary"
        >
          {initials(account)}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium">{account.name ?? 'No name yet'}</p>
          <p className="truncate text-sm text-ink-soft">{account.email}</p>
        </div>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-sm font-medium">Display name</span>
          <input
            value={name}
            maxLength={80}
            autoComplete="name"
            onChange={(e) => setName(e.target.value)}
            className={INPUT}
          />
        </label>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Save name
        </button>
      </form>
      <Note note={note} />
    </Card>
  )
}

function EmailForm({ account }: { account: Account }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const { busy, note, run } = useAction()
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="block text-sm font-medium">Email</span>
          <span className="text-ink-soft">{account.email}</span>
        </p>
        {!open && (
          <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
            Change email
          </button>
        )}
      </div>
      {open && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(
              () => changeEmail(email.trim()),
              `We sent a link to ${email.trim()}. Open it to finish the change; your address stays the same until then.`,
            )
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-sm font-medium">New email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT}
            />
          </label>
          <button type="submit" className={PRIMARY} disabled={busy}>
            Send link
          </button>
        </form>
      )}
      <div className="mt-2">
        <Note note={note} />
      </div>
    </div>
  )
}

function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const { busy, note, run } = useAction()
  const label = hasPassword ? 'Change password' : 'Set a password'
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="block text-sm font-medium">Password</span>
          <span className="text-ink-soft">
            {hasPassword ? 'Set' : 'None yet: you sign in with Google or an email link.'}
          </span>
        </p>
        {!open && (
          <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
            {label}
          </button>
        )}
      </div>
      {open && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (password.length < MIN_PASSWORD)
              return void run(async () => {
                throw new Error(`Please use at least ${MIN_PASSWORD} characters.`)
              })
            void run(async () => {
              await changePassword(password)
              setPassword('')
              setOpen(false)
            }, 'Password saved.')
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="mb-1 block text-sm font-medium">New password</span>
            <input
              type="password"
              required
              minLength={MIN_PASSWORD}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={INPUT}
            />
          </label>
          <button type="submit" className={PRIMARY} disabled={busy}>
            Save password
          </button>
        </form>
      )}
      <div className="mt-2">
        <Note note={note} />
      </div>
    </div>
  )
}

function GoogleRow({ account }: { account: Account }) {
  const connected = account.providers.includes('google')
  const onlyWay = connected && !account.providers.includes('email')
  const { busy, note, run } = useAction()
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-3">
          <GoogleMark className="h-5 w-5" />
          <span>
            <span className="block text-sm font-medium">Google</span>
            <span className="text-ink-soft">{connected ? 'Connected' : 'Not connected'}</span>
          </span>
        </p>
        {connected ? (
          <button
            type="button"
            className={BUTTON}
            disabled={busy || onlyWay}
            title={onlyWay ? 'Set a password first, so you can still sign in' : undefined}
            onClick={() => void run(disconnectGoogle, 'Google disconnected.')}
          >
            Disconnect
          </button>
        ) : (
          <button
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() => void run(connectGoogle)}
          >
            Connect Google
          </button>
        )}
      </div>
      <div className="mt-2">
        <Note note={note} />
      </div>
    </div>
  )
}

function SignIn({ account }: { account: Account }) {
  const { busy, note, run } = useAction()
  return (
    <Card title="Signing in" id="sign-in">
      <EmailForm account={account} />
      <PasswordForm hasPassword={account.providers.includes('email')} />
      <GoogleRow account={account} />
      <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4">
        <button
          type="button"
          className={BUTTON}
          onClick={() => void signOut().then(() => navigate('/'))}
        >
          Sign out
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={busy}
          onClick={() => void run(() => signOutEverywhere().then(() => navigate('/')))}
        >
          Sign out on all devices
        </button>
      </div>
      <Note note={note} />
    </Card>
  )
}

function Plan() {
  const access = useAccess()
  const local = useLocalPrices()
  const { busy, note, run } = useAction()
  const [confirming, setConfirming] = useState(false)
  const [keeping, setKeeping] = useState(false)
  if (access.status !== 'ready')
    return (
      <Card title="Plan and billing" id="plan">
        <p className="text-ink-soft">Loading…</p>
      </Card>
    )
  const a = access.access
  const paying = a.status === 'trialing' || a.status === 'active' || a.status === 'past_due'
  const ends = a.status === 'trialing' ? a.trial_ends_at : a.current_period_end
  const cancel = () =>
    void run(async () => {
      await cancelSubscription()
      setConfirming(false)
    }, 'Cancelled. Nothing more will be charged.')
  // Cancelled, but the free week or the paid period still runs: the cancel can be taken back.
  const canKeep = a.cancel_at_period_end && (a.status === 'trialing' || a.status === 'active')
  const keep = () =>
    void run(async () => {
      await keepPlan()
      setKeeping(false)
    }, 'Your plan goes on.')
  return (
    <Card title="Plan and billing" id="plan">
      <p data-testid="plan-status">{describeAccess(a, local)}</p>
      <RepeatTrialNotice />
      {canKeep && keeping && (
        <div
          role="group"
          aria-label="Keep your plan"
          className="rounded-xl border border-line bg-sunken p-4"
        >
          <p>
            {a.status === 'trialing' ? 'Your free week goes on as it was. ' : ''}
            {ends ? `On ${longDate(ends)}` : 'When it ends'} Paddle charges{' '}
            {price(a.interval ?? 'month', local)} to your card, then every{' '}
            {per(a.interval ?? 'month')} until you cancel.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={busy} onClick={keep}>
              Yes, keep my plan
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => setKeeping(false)}
            >
              Leave it cancelled
            </button>
          </div>
        </div>
      )}
      {confirming && (
        <div
          role="group"
          aria-label="Cancel your subscription"
          className="rounded-xl border border-line bg-sunken p-4"
        >
          <p>
            {a.status === 'trialing'
              ? 'Cancel your free week? You won’t be charged'
              : 'Cancel your subscription? You won’t be charged again'}
            {ends ? `, and you keep access until ${longDate(ends)}.` : '.'} Your lessons stay in
            your account, and PDFs, Explore, Play vs computer and Set up stay free.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={DANGER} disabled={busy} onClick={cancel}>
              Yes, cancel
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Keep my plan
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {paying ? (
          <>
            <button
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() => void run(openBillingPortal)}
            >
              {a.status === 'past_due' ? 'Update your card' : 'Manage billing'}
            </button>
            {canKeep && !keeping && (
              <button
                type="button"
                className={PRIMARY}
                disabled={busy}
                onClick={() => setKeeping(true)}
              >
                Keep my plan
              </button>
            )}
            {!a.cancel_at_period_end && !confirming && (
              <button
                type="button"
                className={BUTTON}
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Cancel subscription
              </button>
            )}
          </>
        ) : a.status === 'granted' ? null : (
          <button type="button" className={PRIMARY} onClick={() => openPaywall('plan')}>
            {startLabel(a)}
          </button>
        )}
        <Link to="/pricing" className={BUTTON}>
          See the plan
        </Link>
      </div>
      {!paying && a.status !== 'granted' && (
        <p className="text-sm text-ink-faint">{a.free_week_used ? RETURNING_NOTE : CARD_NOTE}</p>
      )}
      <Note note={note} />
    </Card>
  )
}

function Preferences() {
  const theme = useTheme()
  const sound = useSyncExternalStore(onSoundChange, soundOn)
  const preview = useMovePreviewOn()
  return (
    <Card title="Preferences" id="preferences">
      <p className="text-sm text-ink-soft">Saved on this device.</p>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Theme</legend>
        <div className="flex gap-2">
          {(['light', 'dark'] as const).map((t) => (
            <label key={t} className={`${BUTTON} cursor-pointer has-[:checked]:border-line-strong`}>
              <input
                type="radio"
                name="theme"
                className="mr-2 accent-current"
                checked={theme === t}
                onChange={() => setTheme(t)}
              />
              {t === 'light' ? 'Light' : 'Dark'}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className="h-4 w-4 accent-current"
          checked={sound}
          onChange={(e) => setSoundOn(e.target.checked)}
        />
        Move sounds
      </label>
      {/* Touch screens have no hover, so the switch would do nothing there. */}
      <label className="flex items-center gap-3 [@media(any-hover:none)]:hidden">
        <input
          type="checkbox"
          className="h-4 w-4 accent-current"
          checked={preview}
          onChange={(e) => setMovePreviewOn(e.target.checked)}
        />
        Show a small board when hovering a move
      </label>
    </Card>
  )
}

/** The streak, daily goal and badges: show or hide them, the goal, and forgetting the record. */
function StudyCard() {
  const rec = useStudyRecord()
  const clear = useAction()
  const [confirm, setConfirm] = useState(false)
  if (!rec) return null
  const goal = goalOf(rec)
  return (
    <Card title="Study record" id="study">
      <p className="text-sm text-ink-soft">
        Your streak, daily goal and badges count the lessons you play to the end, by the days of
        this device’s clock. Saved in your account.
      </p>
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className="h-4 w-4 accent-current"
          checked={!isHidden(rec)}
          onChange={(e) => void useStudy.getState().changePrefs({ hidden: !e.target.checked })}
        />
        Show streak, daily goal and badges
      </label>
      <label className="flex items-center gap-3">
        Lessons a day
        <select
          value={goal}
          onChange={(e) => void useStudy.getState().changePrefs({ goal: Number(e.target.value) })}
          className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink"
        >
          {GOALS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
          <option value={0}>No goal</option>
        </select>
      </label>
      <div>
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Forget every study day and badge?</span>
            <button
              type="button"
              className={DANGER}
              disabled={clear.busy}
              onClick={() =>
                void clear.run(async () => {
                  await clearStudy()
                  setConfirm(false)
                }, 'Your study record is cleared.')
              }
            >
              Clear it
            </button>
            <button type="button" className={BUTTON} onClick={() => setConfirm(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button type="button" className={BUTTON} onClick={() => setConfirm(true)}>
            Clear my study record
          </button>
        )}
        <Note note={clear.note} />
      </div>
    </Card>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function YourData() {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const backup = useAction()

  const onDelete = async (e: FormEvent) => {
    e.preventDefault()
    if (typed.trim().toLowerCase() !== CONFIRM) return
    setBusy(true)
    setError(null)
    try {
      await deleteAccount()
      navigate('/', true)
    } catch (err) {
      setError(`Your account could not be deleted: ${message(err)}. Please try again.`)
      setBusy(false)
    }
  }

  return (
    <Card title="Your data" id="data">
      <div>
        <button
          type="button"
          className={BUTTON}
          disabled={backup.busy}
          onClick={() =>
            void backup.run(async () => {
              const data = await exportAll()
              download(`playchessbooks-${data.exportedAt.slice(0, 10)}.json`, JSON.stringify(data))
            })
          }
        >
          Download a backup of my lessons
        </button>
        <Note note={backup.note} />
      </div>
      <div className="border-t border-line-soft pt-4">
        <h3 className="font-semibold">Delete your account</h3>
        <p className="mt-1 leading-relaxed text-ink-soft">
          This deletes your account, every lesson, group and book in your library, and the PDFs you
          kept, right away. It can’t be undone, so download a backup first if you may want your
          lessons later.
          {BILLING_ENABLED && ' Cancel your plan first, or it keeps renewing.'}
        </p>
        <form className="mt-4 space-y-3" onSubmit={onDelete}>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Type “{CONFIRM}” to confirm</span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={INPUT}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            type="submit"
            className={DANGER}
            disabled={busy || typed.trim().toLowerCase() !== CONFIRM}
          >
            {busy ? 'Deleting…' : 'Delete my account'}
          </button>
        </form>
      </div>
    </Card>
  )
}

export function AccountScreen() {
  const auth = useAuth()
  const account = auth.status === 'signedIn' ? auth.account : null
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-2xl space-y-6 px-4 pt-8 pb-12 sm:px-5">
        <h1 className="font-book text-3xl font-semibold tracking-tight">Your account</h1>
        {account && (
          <>
            <Profile account={account} />
            <SignIn account={account} />
            {BILLING_ENABLED && <Plan />}
            <Preferences />
            <StudyCard />
            <YourData />
          </>
        )}
      </main>
    </div>
  )
}
