// SPDX-License-Identifier: GPL-3.0-or-later
// The paid plan: one plan, a free week that starts once a card is entered, then monthly or
// yearly. Everything else is free with an account (PDF books, analysis, play, set up a
// position); the plan adds making lessons (after 3 free ones), their Study mode and the coach. Access comes from the database (`public.my_access()`, built with the Paddle webhook);
// the screens read it with useAccess().
//
// VITE_BILLING_ENABLED=1 turns the plan on. Without it (self-hosted copies, and the hosted site
// until checkout is ready) everyone who is signed in has access and the pricing page only shows
// the plan.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { accessToken, authMode, getAuth, onAuthChange, supabase } from './auth'
import { navigate } from './router'

export const BILLING_ENABLED = import.meta.env.VITE_BILLING_ENABLED === '1'

export type Interval = 'month' | 'year'

/** Prices in US dollars, tax included (Paddle tax mode "internal"). Paddle shows the reader's own
 * currency at checkout. Keep in step with deploy/paddle/plan.json. */
export const PRICES: Record<Interval, number> = { month: 4.99, year: 39.99 }
export const INTERVALS: Interval[] = ['year', 'month']
export const TRIAL_DAYS = 7
/** Lessons a new account can make without the plan. Keep in step with
 * private.limits('free_lessons_per_account') (supabase/migrations). */
export const FREE_LESSONS = 3
/** The plan's upper limit, against abuse and far above normal use: a small note near the plan
 * (PlanCard, llms.txt), never part of the offer. Keep in step with
 * private.limits('paid_reads_per_user_per_month') (supabase/migrations). */
export const FAIR_USE_NOTE =
  'Fair use: up to 300 pages a month, a limit that is only there to prevent abuse.'
/** PDFs saved in an account: those of its latest books. Older ones make room by themselves
 * (lib/cloudRepo.ts); their books and lessons stay. Not above
 * private.limits('book_files_per_user') (supabase/migrations). */
export const SAVED_PDFS = 10
/** Under every "Start your free week" button, so the card form is no surprise. */
export const CARD_NOTE = `Card required. Cancel before day ${TRIAL_DAYS} and pay nothing.`
/** The same place for a reader who has had the free week. */
export const RETURNING_NOTE = 'No free week this time: you pay today. Cancel any time.'
/** Days to ask for a full refund after a payment (/refunds; Paddle allows 14 to 90). */
export const REFUND_DAYS = 14

/** Free with an account, no card. Keep in step with private.limits (supabase/migrations). */
export const FREE_FEATURES: string[] = [
  'Open as many PDF chess books as you like: your library keeps every book and its lessons',
  `The PDF files of your latest ${SAVED_PDFS} books saved in your account, to open on any device`,
  'Analyze any position with the engine, or play it out against the computer',
  'Set up any position on a board',
  `Turn ${FREE_LESSONS} book pages into lessons, with Study mode, to see how it works`,
]

/** What the plan adds. Keep in step with private.limits (supabase/migrations). */
export const PLAN_FEATURES: string[] = [
  'Turn photos and PDF pages of all your chess books into lessons',
  'Study every lesson with Guess the move',
  'The AI coach: written explanations of moves and positions, based on the engine’s analysis, up to 40 a day',
  'Everything that is free: PDF books, analysis, play against the computer, set up a position',
  'Your library on every device, and export it any time',
]

/** Prices for the visitor's country, from Paddle (previewPrices in lib/paddle.ts). */
export type LocalPrices = Record<Interval, { text: string; amount: number }>

/** The price as text: the visitor's local price once Paddle has answered, else US dollars. */
export const price = (interval: Interval, local?: LocalPrices | null) =>
  local?.[interval].text ?? `US$${PRICES[interval].toFixed(2)}`
export const per = (interval: Interval) => (interval === 'year' ? 'year' : 'month')
/** "save 33%": the yearly price against twelve months. */
export const yearlySaving = (local?: LocalPrices | null) => {
  const [m, y] = local ? [local.month.amount, local.year.amount] : [PRICES.month, PRICES.year]
  return Math.round((1 - y / (m * 12)) * 100)
}

let localPrices: LocalPrices | null = null
let localPricesLoad: Promise<LocalPrices | null> | null = null

/** Asks Paddle once per page load for the visitor's prices. Paddle finds the country from the
 * IP address; the prices per country are in deploy/paddle/plan.json. Null without billing or
 * Paddle settings, or when Paddle can't be reached (US dollars are shown then). */
export function loadLocalPrices(): Promise<LocalPrices | null> {
  if (!BILLING_ENABLED || !import.meta.env.VITE_PADDLE_CLIENT_TOKEN) return Promise.resolve(null)
  localPricesLoad ??= import('./paddle')
    .then((m) => m.previewPrices())
    .then((p) => (localPrices = p))
    .catch(() => null)
  return localPricesLoad
}

/** The visitor's local prices; null (US dollars shown) until Paddle answers. */
export function useLocalPrices(): LocalPrices | null {
  const [p, setP] = useState(localPrices)
  useEffect(() => {
    let on = true
    void loadLocalPrices().then((v) => {
      if (on) setP(v)
    })
    return () => {
      on = false
    }
  }, [])
  return p
}

export type AccessStatus = 'none' | 'trialing' | 'active' | 'past_due' | 'canceled' | 'granted'

/** One row of `public.my_access()`. */
export interface Access {
  has_access: boolean
  status: AccessStatus
  trial_ends_at: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
  interval: Interval | null
  /** Lessons this account can still make without the plan (0 once used, also after a new
   * account on the same mailbox). */
  free_lessons_left: number
  /** The lessons made with the free ones: their Study mode stays open without the plan. */
  free_lesson_ids: string[]
  /** This person has had their free week, here or on an earlier account with the same mailbox:
   * checkout uses the price without one, and charges on the day. */
  free_week_used: boolean
  /** A second free week was started all the same (an old page, two tabs). It doesn't open the
   * plan, but Paddle will charge for it on this date unless it is cancelled. */
  repeat_trial_ends_at: string | null
  repeat_trial_interval: Interval | null
}

export type AccessState = { status: 'loading' } | { status: 'ready'; access: Access }

const OPEN: Access = {
  has_access: true,
  status: 'granted',
  trial_ends_at: null,
  current_period_end: null,
  cancel_at_period_end: false,
  interval: null,
  free_lessons_left: 0,
  free_lesson_ids: [],
  free_week_used: false,
  repeat_trial_ends_at: null,
  repeat_trial_interval: null,
}

const NONE: Access = { ...OPEN, has_access: false, status: 'none' }

/** A row from the database, filled in where an older `my_access()` (before the free lessons, or
 * before the free week was remembered) leaves the new columns out. Without the free week's
 * column, an account that has had any plan has had its free week. */
export function toAccess(row: Partial<Access> | undefined | null): Access {
  if (!row) return NONE
  return {
    ...NONE,
    ...row,
    free_lessons_left: Math.max(0, row.free_lessons_left ?? 0),
    free_lesson_ids: row.free_lesson_ids ?? [],
    free_week_used: row.free_week_used ?? !['none', 'granted'].includes(row.status ?? NONE.status),
  }
}

let state: AccessState = BILLING_ENABLED ? { status: 'loading' } : { status: 'ready', access: OPEN }
let loadedFor: string | null = null
const listeners = new Set<() => void>()
function set(next: AccessState) {
  state = next
  listeners.forEach((fn) => fn())
}

/** The e2e tests' stand-in for a subscription (VITE_FAKE_AUTH builds only). */
export const FAKE_ACCESS_KEY = 'pcb-e2e-access'

async function fetchAccess(): Promise<Access> {
  if (authMode === 'fake') {
    // The stand-in account has access unless a test says otherwise; a test's account
    // without access starts with its free lessons.
    const saved = localStorage.getItem(FAKE_ACCESS_KEY)
    return saved
      ? toAccess({ free_lessons_left: FREE_LESSONS, ...(JSON.parse(saved) as Partial<Access>) })
      : OPEN
  }
  const { data, error } = await supabase().rpc('my_access')
  if (error) throw new Error(error.message)
  return toAccess((Array.isArray(data) ? data[0] : data) as Partial<Access> | undefined)
}

/** After a lesson is saved: the database may have used a free lesson for it, so read the
 * access again. The e2e stand-in counts the free lesson here (it has no database). */
export async function lessonSaved(id: string): Promise<void> {
  if (!BILLING_ENABLED) return
  if (authMode === 'fake') {
    const saved = localStorage.getItem(FAKE_ACCESS_KEY)
    if (saved) {
      const a = toAccess({
        free_lessons_left: FREE_LESSONS,
        ...(JSON.parse(saved) as Partial<Access>),
      })
      if (!a.has_access && a.free_lessons_left > 0 && !a.free_lesson_ids.includes(id))
        localStorage.setItem(
          FAKE_ACCESS_KEY,
          JSON.stringify({
            ...a,
            free_lessons_left: a.free_lessons_left - 1,
            free_lesson_ids: [...a.free_lesson_ids, id],
          }),
        )
    }
  }
  await refreshAccess()
}

/** Reads the signed-in account's access again (after checkout, or when it may have changed). */
export async function refreshAccess(): Promise<void> {
  if (!BILLING_ENABLED) return
  const auth = getAuth()
  if (auth.status !== 'signedIn') {
    loadedFor = null
    return set({ status: 'loading' })
  }
  loadedFor = auth.account.id
  try {
    set({ status: 'ready', access: await fetchAccess() })
  } catch {
    // Can't tell (offline, or billing not deployed yet): don't lock anything over it. The
    // server still refuses paid work without access.
    set({ status: 'ready', access: OPEN })
  }
}

if (BILLING_ENABLED) {
  onAuthChange(() => {
    const auth = getAuth()
    const id = auth.status === 'signedIn' ? auth.account.id : null
    if (id !== loadedFor) void refreshAccess()
  })
}

/** The signed-in account's access, once read (null while loading or signed out). */
export const currentAccess = (): Access | null => (state.status === 'ready' ? state.access : null)

export function useAccess(): AccessState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => state,
    () => state,
  )
}

const API = `${((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')}/api/v1`

/** POSTs to the API's billing endpoints; an error answer becomes an Error with its message. */
async function billingApi<T>(path: string): Promise<T> {
  const token = await accessToken()
  const r = await fetch(`${API}/billing/${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => null)
  const body = (await r?.json().catch(() => ({}))) as
    (T & { error?: { message?: string } }) | undefined
  if (!r?.ok) throw new Error(body?.error?.message ?? 'Something went wrong. Please try again.')
  return body as T
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** After checkout: the webhook writes the subscription a moment later, so ask again until it
 * shows (about half a minute), then open the library. */
async function waitForAccess(): Promise<'ready' | 'repeat' | 'late'> {
  for (let i = 0; i < 20; i++) {
    await refreshAccess()
    if (state.status === 'ready' && state.access.repeat_trial_ends_at) return 'repeat'
    if (state.status === 'ready' && state.access.status !== 'none' && state.access.has_access)
      return 'ready'
    await sleep(1500)
  }
  return 'late'
}

/** The welcome after checkout: `waiting` while the webhook catches up, then `ready`
 * (`confirmed` false when the plan hasn't shown up yet, so the dialog doesn't promise dates;
 * `repeat` when the checkout started a second free week, which doesn't open the plan). */
export type Welcome =
  null | { status: 'waiting' } | { status: 'ready'; confirmed: boolean; repeat?: boolean }
let welcome: Welcome = null
const welcomeListeners = new Set<() => void>()
function setWelcome(next: Welcome) {
  welcome = next
  welcomeListeners.forEach((fn) => fn())
}
export function useWelcome(): Welcome {
  return useSyncExternalStore(
    (fn) => {
      welcomeListeners.add(fn)
      return () => welcomeListeners.delete(fn)
    },
    () => welcome,
    () => welcome,
  )
}
export const closeWelcome = () => setWelcome(null)

/** A finished checkout: wait for the plan, then open the library with the welcome on top. */
async function welcomeAfterCheckout(closeCheckout: () => void = () => undefined) {
  setWelcome({ status: 'waiting' })
  const result = await waitForAccess()
  closeCheckout()
  navigate('/library')
  setWelcome({ status: 'ready', confirmed: result === 'ready', repeat: result === 'repeat' })
}

let listening = false
async function paddleReady() {
  const { loadPaddle, onPaddleEvent } = await import('./paddle')
  const paddle = await loadPaddle()
  if (!listening) {
    listening = true
    onPaddleEvent((e) => {
      if (e.name !== 'checkout.completed') return
      void welcomeAfterCheckout(() => paddle.Checkout.close())
    })
  }
  return paddle
}

/** Why checkout doesn't open for this account, or null when it may. `offered` is what the page
 * said when the button was pressed. */
export function checkoutBlocked(a: Access, offered: Access | null): string | null {
  if (a.repeat_trial_ends_at)
    return 'A second free week is still open on your account. Cancel it on your account page first, so you don’t pay twice.'
  if (isSubscribed(a))
    return a.cancel_at_period_end
      ? 'Your plan is still running. To go on with it, press “Keep my plan” on your account page.'
      : 'You already have the plan. It’s on your account page.'
  // The page offered a free week, but it was used in the meantime (another tab, an earlier
  // account): say so before asking for money. The page now shows the right terms.
  if (a.free_week_used && offered && !offered.free_week_used)
    return 'You’ve already had your free week, so the plan starts with a payment today. Press the button again to go on.'
  return null
}

/** Starts the plan: Paddle checkout, where the reader enters a card. The first time it opens
 * with a free week; after that it is paid on the day (the database refuses a second free week,
 * see docs/billing.md). Resolves once the checkout is open; when it completes, the app waits
 * for the webhook and opens the library. */
export async function startCheckout(interval: Interval): Promise<void> {
  if (authMode !== 'fake' && getAuth().status !== 'signedIn')
    throw new Error('Please sign in first.')
  const offered = currentAccess()
  // Read again: this decides whether the reader pays today.
  const access = await fetchAccess().catch(() => {
    throw new Error('We couldn’t check your account just now. Please try again in a moment.')
  })
  const blocked = checkoutBlocked(access, offered)
  if (blocked) {
    set({ status: 'ready', access })
    throw new Error(blocked)
  }
  if (authMode === 'fake') {
    const days = access.free_week_used ? (interval === 'year' ? 365 : 30) : TRIAL_DAYS
    const ends = new Date(Date.now() + days * 86_400_000).toISOString()
    localStorage.setItem(
      FAKE_ACCESS_KEY,
      JSON.stringify(
        access.free_week_used
          ? { has_access: true, status: 'active', current_period_end: ends, interval }
          : { has_access: true, status: 'trialing', trial_ends_at: ends, interval },
      ),
    )
    return welcomeAfterCheckout()
  }
  const auth = getAuth()
  if (auth.status !== 'signedIn') throw new Error('Please sign in first.')
  const { PADDLE_PRICES, PADDLE_PRICES_NO_TRIAL } = await import('./paddle')
  // Never the free-week price instead when the other one isn't set.
  const priceId = (access.free_week_used ? PADDLE_PRICES_NO_TRIAL : PADDLE_PRICES)[interval]
  if (!priceId)
    throw new Error(
      access.free_week_used
        ? 'Starting again isn’t open just now. Please try again soon.'
        : 'Checkout isn’t open yet. Please try again soon.',
    )
  const paddle = await paddleReady()
  paddle.Checkout.open({
    items: [{ priceId, quantity: 1 }],
    ...(auth.account.email ? { customer: { email: auth.account.email } } : {}),
    // The webhook finds the account by this id (billing_apply_event).
    customData: { user_id: auth.account.id },
    settings: {
      displayMode: 'overlay',
      variant: 'one-page',
      allowLogout: false,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    },
  })
}

/** A Paddle payment link (/pricing?_ptxn=txn_…, e.g. from an email about a failed payment):
 * Paddle.js opens that transaction's checkout by itself once it is loaded. */
export async function openPaymentLink(): Promise<void> {
  if (!new URLSearchParams(location.search).has('_ptxn')) return
  await paddleReady()
}

/** Paddle's customer portal: card, invoices, switch between monthly and yearly. */
export async function openBillingPortal(): Promise<void> {
  // Open the tab now: browsers block a window opened after an await.
  const tab = window.open('', '_blank')
  try {
    const { url } = await billingApi<{ url: string }>('portal')
    if (tab) tab.location.href = url
    else location.href = url
  } catch (err) {
    tab?.close()
    throw err
  }
}

/** Cancels at the end of the paid period (or of the free week: then nothing is charged).
 * Returns when access ends. */
export async function cancelSubscription(): Promise<string | null> {
  if (authMode === 'fake') {
    const saved = JSON.parse(localStorage.getItem(FAKE_ACCESS_KEY) ?? '{}') as Partial<Access>
    localStorage.setItem(FAKE_ACCESS_KEY, JSON.stringify({ ...saved, cancel_at_period_end: true }))
    await refreshAccess()
    return saved.trial_ends_at ?? saved.current_period_end ?? null
  }
  const { ends_at } = await billingApi<{ ends_at: string | null }>('cancel')
  // The webhook updates the row a moment later; show the cancel straight away.
  if (state.status === 'ready')
    set({ status: 'ready', access: { ...state.access, cancel_at_period_end: true } })
  setTimeout(() => void refreshAccess(), 4000)
  return ends_at
}

/** Takes back a cancel that hasn't happened yet: the plan goes on, and is paid on its date. */
export async function keepPlan(): Promise<void> {
  if (authMode === 'fake') {
    const saved = JSON.parse(localStorage.getItem(FAKE_ACCESS_KEY) ?? '{}') as Partial<Access>
    localStorage.setItem(FAKE_ACCESS_KEY, JSON.stringify({ ...saved, cancel_at_period_end: false }))
    return refreshAccess()
  }
  await billingApi('keep')
  if (state.status === 'ready')
    set({ status: 'ready', access: { ...state.access, cancel_at_period_end: false } })
  setTimeout(() => void refreshAccess(), 4000)
}

/** Ends a second free week at once, before Paddle charges for it. */
export async function cancelRepeatTrial(): Promise<void> {
  const gone = { repeat_trial_ends_at: null, repeat_trial_interval: null }
  if (authMode === 'fake') {
    const saved = JSON.parse(localStorage.getItem(FAKE_ACCESS_KEY) ?? '{}') as Partial<Access>
    localStorage.setItem(FAKE_ACCESS_KEY, JSON.stringify({ ...saved, ...gone }))
    return refreshAccess()
  }
  await billingApi('repeat-trial/cancel')
  if (state.status === 'ready') set({ status: 'ready', access: { ...state.access, ...gone } })
  setTimeout(() => void refreshAccess(), 4000)
}

/** "14 December 2026". */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** An account with a subscription that still runs (free week, paid, or a renewal that failed
 * but is still in its grace days): the pricing page sends it to its account page instead.
 * Access given by hand ('granted', also what the app assumes when billing is off) isn't a
 * subscription. */
export const isSubscribed = (a: Access) =>
  a.status === 'trialing' || a.status === 'active' || a.status === 'past_due'

/** One line about the account's plan, for the account page. */
export function describeAccess(a: Access, local?: LocalPrices | null): string {
  const end = a.current_period_end ? longDate(a.current_period_end) : null
  switch (a.status) {
    case 'trialing':
      return a.trial_ends_at
        ? `Free week: ends on ${longDate(a.trial_ends_at)}. ${a.cancel_at_period_end ? 'You won’t be charged.' : `Then ${price(a.interval ?? 'month', local)} a ${per(a.interval ?? 'month')}.`}`
        : 'Free week.'
    case 'active':
      return a.cancel_at_period_end && end
        ? `Cancelled: access until ${end}.`
        : `${a.interval === 'year' ? 'Yearly' : 'Monthly'} plan${end ? `, renews on ${end}` : ''}.`
    case 'past_due':
      return 'Your last payment didn’t go through. Please update your card to keep access.'
    case 'canceled':
      return 'Your plan has ended. Your lessons and books are safe, and everything free stays open: start again any time to make lessons and use the coach.'
    case 'granted':
      return 'Full access.'
    default:
      return a.free_lessons_left > 0
        ? `Free account: ${freeLessonsText(a.free_lessons_left)} left to make.`
        : 'Free account.'
  }
}

/** "1 free lesson", "3 free lessons". */
export const freeLessonsText = (n: number) => `${n} free ${n === 1 ? 'lesson' : 'lessons'}`

/** Without the plan: no new lessons once the free ones are used. */
export const lessonsLocked = (a: Access) => !a.has_access && a.free_lessons_left <= 0
/** Without the plan: Study mode only on the lessons made with the free ones. */
export const studyLocked = (a: Access, lessonId: string) =>
  !a.has_access && !a.free_lesson_ids.includes(lessonId)
/** The coach comes with the plan (the free week included). */
export const coachLocked = (a: Access) => !a.has_access
/** Had a plan that ended (or a payment that failed): "Start again". */
export const isLapsed = (a: Access) => a.status === 'canceled' || a.status === 'past_due'
/** What the button that opens checkout says. Never "free week" to someone who has had it. */
export const startLabel = (a: Access | null) =>
  !a?.free_week_used ? 'Start your free week' : isLapsed(a) ? 'Start again' : 'Start the plan'
/** The same in the middle of a sentence. */
export const startWords = (a: Access | null) =>
  !a?.free_week_used ? 'start your free week' : isLapsed(a) ? 'start again' : 'start the plan'
/** Under that button: what is paid, and when. */
export const startNote = (a: Access | null, interval: Interval, local?: LocalPrices | null) =>
  a?.free_week_used
    ? `${price(interval, local)} a ${per(interval)}. ${RETURNING_NOTE}`
    : `${TRIAL_DAYS} days free, then ${price(interval, local)} a ${per(interval)}. ${CARD_NOTE}`

/** What happens to a second free week that is left alone. */
export function repeatTrialText(a: Access, local?: LocalPrices | null): string {
  const cost = a.repeat_trial_interval
    ? `${price(a.repeat_trial_interval, local)} for the first ${per(a.repeat_trial_interval)}`
    : 'the plan’s price'
  const at = a.repeat_trial_ends_at
  const when = at && Date.parse(at) > Date.now() ? `on ${longDate(at)}` : 'soon'
  return `Nothing has been charged for it. If you leave it, Paddle charges ${cost} ${when}, and the plan opens then. To have the plan today, cancel it and start again.`
}
