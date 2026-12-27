// SPDX-License-Identifier: GPL-3.0-or-later
// Accounts (Supabase Auth). Everything but the landing and about pages needs a signed-in user;
// their library lives in their account (lib/cloudRepo.ts) and API calls carry their access token.
//
// The e2e tests build the app with VITE_FAKE_AUTH=1: a stand-in sign-in that keeps the library
// in this browser. It is fixed at build time: production builds leave it unset, and nothing at
// run time can switch it on.
import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { setRepo } from './repo'
import { navigate } from './router'
import { readSource, sourceParams, type SignupSource } from './signupSource'

export interface Account {
  id: string
  email: string | null
  /** The name the reader chose, else the one their Google account gave. */
  name: string | null
  /** How they can sign in: 'email' (password, email links) and/or 'google'. */
  providers: string[]
}

interface UserLike {
  id: string
  email?: string | null
  user_metadata?: Record<string, unknown>
  app_metadata?: Record<string, unknown>
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export function accountOf(user: UserLike): Account {
  const meta = user.user_metadata ?? {}
  const providers = user.app_metadata?.providers
  return {
    id: user.id,
    email: user.email ?? null,
    name: text(meta.display_name) ?? text(meta.full_name) ?? text(meta.name),
    providers: Array.isArray(providers) ? providers.map(String) : ['email'],
  }
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; account: Account }
  /** Opened from a password-reset email (or an invitation, `invited`): signed in, and asked
   * for a new password. */
  | { status: 'recovery'; account: Account; invited?: boolean }

export type AuthMode = 'supabase' | 'fake' | 'unconfigured'

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const FAKE = import.meta.env.VITE_FAKE_AUTH === '1'

export const authMode: AuthMode = FAKE ? 'fake' : URL && KEY ? 'supabase' : 'unconfigured'

let state: AuthState = { status: 'loading' }
const listeners = new Set<() => void>()
function set(next: AuthState) {
  state = next
  listeners.forEach((fn) => fn())
}

export const getAuth = () => state

/** Calls `fn` whenever the auth state changes. Returns a function that stops it. */
export function onAuthChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** A same-site path to go to after signing in; anything else becomes the library. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return '/library'
  if (/^\/(login|signup|check-email|auth\/confirm|reset-password)(\/|\?|$)/.test(next))
    return '/library'
  return next
}

/** Where the password-reset email leads: a form for the new password (App.tsx). */
export const RESET_PATH = '/reset-password'
/** Where the other account emails lead (sign-up, invitation, sign-in link, email change). Their
 * templates are in supabase/templates. */
export const CONFIRM_PATH = '/auth/confirm'
/** Where a new email account waits for its confirmation link (components/CheckEmailScreen). */
export const CHECK_EMAIL_PATH = '/check-email'

let linkProblem: string | null = null
/** Why the reset link that opened the app didn't work, when it didn't. */
export const resetLinkProblem = () => linkProblem

const GOOGLE_FAILED = 'Signing in with Google didn’t finish. Please try again.'

const LINK_FAILED =
  'This link didn’t work. It may have expired or been used already, or it was opened in ' +
  'a different browser from the one you asked for it in.'

function reportLinkProblem(message: string) {
  linkProblem = message
  set({ ...state }) // a new snapshot, so the screens read the problem
  // Already signed in on this browser: the link isn't needed, carry on to the library.
  if (state.status === 'signedIn' && window.location.pathname === CONFIRM_PATH)
    navigate('/library', true)
}

/** What an email link asks for: `type` as in Supabase's `verifyOtp`. */
type LinkType = 'recovery' | 'email' | 'signup' | 'magiclink' | 'invite' | 'email_change'
const LINK_TYPES: readonly LinkType[] = [
  'recovery',
  'email',
  'signup',
  'magiclink',
  'invite',
  'email_change',
]

interface EmailLink {
  path: string
  tokenHash: string | null
  type: LinkType
  code: string | null
  error: string | null
  /** Where to go once signed in (Google sign-in passes it through, see signInWithGoogle). */
  next: string
  source: SignupSource | null
  /** Back from Google's sign-in, not from an email. */
  google: boolean
}

/** The parts of an account email's link in the address, on the reset and confirm pages only.
 * Two kinds of link reach them: `?token_hash=…&type=…` (our templates, supabase/templates: work in
 * any browser) and Supabase's default `?code=…` (PKCE: works only in the browser that asked for
 * it). A link that failed on Supabase's side arrives with `error_code` in the query or the hash. */
function readEmailLink(): EmailLink | null {
  const path = window.location.pathname.replace(/\/+$/, '')
  if (path !== RESET_PATH && path !== CONFIRM_PATH) return null
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const get = (key: string) => query.get(key) ?? hash.get(key)
  const asked = query.get('type') as LinkType | null
  const type = asked && LINK_TYPES.includes(asked) ? asked : path === RESET_PATH ? 'recovery' : null
  const link = {
    path,
    tokenHash: type ? query.get('token_hash') : null,
    type: type ?? 'email',
    code: query.get('code'),
    error: get('error_code') ?? get('error_description') ?? get('error'),
    next: safeNext(query.get('next')),
    source: readSource(query),
    google: query.get('via') === 'google',
  }
  return link.tokenHash || link.code || link.error ? link : null
}

/** Takes the one-time token out of the address, so a reload or a shared screenshot can't reuse it. */
function clearLink(link: EmailLink) {
  window.history.replaceState(window.history.state, '', link.path)
}

/** Where a link goes once it has signed the user in. A new password is asked on the reset page. */
function afterLink(link: EmailLink, account: Account) {
  if (link.type === 'recovery' || link.type === 'invite') {
    set({ status: 'recovery', account, invited: link.type === 'invite' })
    navigate(RESET_PATH, true)
  } else navigate(link.type === 'email_change' ? '/account' : link.next, true)
}

/** What the build's static pages show (src/prerender.tsx): a visitor who isn't signed in. */
const SERVER_STATE: AuthState = { status: 'signedOut' }

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => state,
    () => SERVER_STATE,
  )
}

// ---- Supabase ------------------------------------------------------------------------------

let client: SupabaseClient | null = null
let started: Promise<void> | null = null
let repoUser: string | null = null

/** The Supabase client, after startAuth(). */
export function supabase(): SupabaseClient {
  if (!client) throw new Error('Accounts are not set up.')
  return client
}

async function startSupabase() {
  const [{ createClient }, { cloudRepo }, { withOfflineCopy }] = await Promise.all([
    import('@supabase/supabase-js'),
    import('./cloudRepo'),
    import('./offlineRepo'),
  ])
  const sb = createClient(URL!, KEY!, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  })
  client = sb
  const link = readEmailLink()
  // Don't call Supabase from inside this callback (supabase-js can deadlock); only record it.
  sb.auth.onAuthStateChange((event, session) => {
    const user = session?.user
    if (!user || user.is_anonymous) {
      repoUser = null
      setRepo(null)
      set({ status: 'signedOut' })
      return
    }
    if (repoUser !== user.id) {
      repoUser = user.id
      // Readable offline: reads keep a copy in this browser (lib/offlineRepo.ts).
      setRepo(withOfflineCopy(cloudRepo(sb, user.id), user.id))
    }
    const account = accountOf(user)
    if (event === 'PASSWORD_RECOVERY') set({ status: 'recovery', account })
    else if (state.status !== 'recovery' || event === 'USER_UPDATED') {
      set({ status: 'signedIn', account })
    }
  })
  if (link) await openEmailLink(sb, link)
}

async function openEmailLink(sb: SupabaseClient, link: EmailLink) {
  // supabase-js reads a `?code=` link by itself (detectSessionInUrl); this waits for it.
  const { error: initError } = await sb.auth.initialize()
  clearLink(link)
  if (link.tokenHash) {
    // Signs in (a reset link sends PASSWORD_RECOVERY, which opens the new-password form).
    const { data, error } = await sb.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type })
    const user = data.user
    if (error || !user) return reportLinkProblem(LINK_FAILED)
    return afterLink(link, accountOf(user))
  }
  if (link.error || initError) return reportLinkProblem(link.google ? GOOGLE_FAILED : LINK_FAILED)
  if (link.path === CONFIRM_PATH) {
    if (link.source) await keepSignupSource(sb, link.source)
    navigate(link.next, true)
  }
}

/** A new account made with Google keeps where its reader came from (sign-up by email saves it at
 * sign-up). Only once, and only for an account made in the last hour. */
async function keepSignupSource(sb: SupabaseClient, source: SignupSource) {
  const { data } = await sb.auth.getUser()
  const user = data.user
  if (!user || user.user_metadata?.signup_source) return
  if (Date.now() - new Date(user.created_at).getTime() > 3_600_000) return
  await sb.auth.updateUser({ data: { signup_source: source } })
}

// ---- Stand-in for the e2e tests ------------------------------------------------------------

const FAKE_KEY = 'pcb-e2e-account'
const FAKE_PROFILE = 'pcb-e2e-profile'
/** Set by a test: sign-up then waits for an email link, like the real one. */
const FAKE_CONFIRM = 'pcb-e2e-confirm-email'
/** Set by a test: the addresses that already have a confirmed account. */
const FAKE_EXISTING = 'pcb-e2e-existing'

interface FakeProfile {
  name?: string | null
  providers?: string[]
}
const fakeProfile = (): FakeProfile => JSON.parse(localStorage.getItem(FAKE_PROFILE) ?? '{}')
function saveFakeProfile(p: FakeProfile) {
  localStorage.setItem(FAKE_PROFILE, JSON.stringify({ ...fakeProfile(), ...p }))
}
const fakeAccount = (email: string): Account => ({
  id: 'e2e-user',
  email,
  name: fakeProfile().name ?? null,
  providers: fakeProfile().providers ?? ['email'],
})

async function startFake(link: EmailLink | null = null) {
  if (link) clearLink(link)
  if (link?.tokenHash) {
    // A stand-in email link: signs in its account, then goes where the real link would.
    localStorage.setItem(FAKE_KEY, localStorage.getItem(FAKE_KEY) ?? 'reader@example.com')
    await startFake()
    if (state.status === 'signedIn') afterLink(link, state.account)
    return
  }
  if (link) linkProblem = LINK_FAILED
  const email = localStorage.getItem(FAKE_KEY)
  const { localRepo } = await import('./localRepo')
  setRepo(email ? localRepo : null)
  set(email ? { status: 'signedIn', account: fakeAccount(email) } : { status: 'signedOut' })
}

/** Like supabase-js, a sign-in in another tab signs this one in too. */
function followOtherTabs() {
  window.addEventListener('storage', (e) => {
    if (e.key === FAKE_KEY) void startFake()
  })
}

function fakeSignIn(email: string): Promise<void> {
  localStorage.setItem(FAKE_KEY, email)
  return startFake()
}

/** Re-reads the stand-in account after a change on the account page. */
const fakeRefresh = () => startFake()

// ---- What the screens call -----------------------------------------------------------------

/** Restores the saved session (once). The app waits for it before showing a screen. */
export function startAuth(): Promise<void> {
  started ??= (async () => {
    if (authMode === 'fake') {
      followOtherTabs()
      return startFake(readEmailLink())
    }
    if (authMode === 'unconfigured') return set({ status: 'signedOut' })
    try {
      await startSupabase()
    } catch {
      set({ status: 'signedOut' })
    }
  })()
  return started
}

/** Signing in to an account whose email isn't confirmed yet. */
export const NOT_CONFIRMED = 'Please confirm your email first: open the link we sent you.'

/** Supabase's messages, in the app's words where they're unclear. */
function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match.'
  if (/email not confirmed/i.test(message)) return NOT_CONFIRMED
  if (/already registered/i.test(message)) return 'There is already an account with this email.'
  const wait = message.match(/after (\d+) seconds?/i)
  if (wait) return `Please wait ${wait[1]} seconds, then try again.`
  if (/rate limit/i.test(message))
    return 'We’ve sent a lot of emails just now. Please wait a few minutes, then try again.'
  if (/captcha/i.test(message)) return 'Please complete the check above, then try again.'
  if (/provider is not enabled|unsupported provider/i.test(message))
    return 'Signing in with Google isn’t turned on yet. Please use your email for now.'
  if (/manual linking is disabled/i.test(message))
    return 'Connecting Google isn’t turned on yet. Please try again later.'
  if (/same.*password|different from the old/i.test(message))
    return 'Please choose a password you haven’t used for this account before.'
  if (/reauthenticat/i.test(message))
    return 'For safety, please sign out, sign in again, and then change your password.'
  return message
}

/** `captchaToken`: from the Turnstile check, when it is turned on (components/Turnstile). */
export async function signIn(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<void> {
  if (authMode === 'fake') {
    if (localStorage.getItem(FAKE_CONFIRM) === '1') throw new Error(NOT_CONFIRMED)
    return fakeSignIn(email)
  }
  const { error } = await supabase().auth.signInWithPassword({
    email,
    password,
    options: { captchaToken },
  })
  if (error) throw new Error(friendly(error.message))
}

/** What signing up led to: signed in at once, waiting for the email link, or (no email sent)
 * the address already has a confirmed account. */
export type SignUpResult = 'signedIn' | 'confirm' | 'existing'

/** Creates the account. */
export async function signUp(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<SignUpResult> {
  if (authMode === 'fake') {
    if (JSON.parse(localStorage.getItem(FAKE_EXISTING) ?? '[]').includes(email)) return 'existing'
    if (localStorage.getItem(FAKE_CONFIRM) === '1') return 'confirm'
    await fakeSignIn(email)
    return 'signedIn'
  }
  const { data, error } = await supabase().auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/library`,
      captchaToken,
      data: readSource() ? { signup_source: readSource() } : undefined,
    },
  })
  if (error) throw new Error(friendly(error.message))
  if (data.session) return 'signedIn'
  // With "Confirm email" on, Supabase answers a sign-up for a confirmed address with a user that
  // has no identities, and sends no email.
  if (data.user && data.user.identities?.length === 0) return 'existing'
  return 'confirm'
}

/** Sends the sign-up confirmation email again. Resolves to 'confirmed' when the address needs
 * no confirming any more. */
export async function resendConfirmation(
  email: string,
  captchaToken?: string,
): Promise<'sent' | 'confirmed'> {
  if (authMode === 'fake') {
    return JSON.parse(localStorage.getItem(FAKE_EXISTING) ?? '[]').includes(email)
      ? 'confirmed'
      : 'sent'
  }
  const { error } = await supabase().auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${window.location.origin}/library`, captchaToken },
  })
  if (error && /already (been )?confirmed/i.test(error.message)) return 'confirmed'
  if (error) throw new Error(friendly(error.message))
  return 'sent'
}

export async function sendPasswordReset(email: string, captchaToken?: string): Promise<void> {
  if (authMode === 'fake') return
  const { error } = await supabase().auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}${RESET_PATH}`,
    captchaToken,
  })
  if (error) throw new Error(friendly(error.message))
}

/** Emails a link that signs in without a password (Supabase "magic link"). Only for existing
 * accounts: creating one goes through sign-up, which shows the terms. Says nothing about whether
 * the email has an account. */
export async function sendSignInLink(email: string, captchaToken?: string): Promise<void> {
  if (authMode === 'fake') return
  const { error } = await supabase().auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${window.location.origin}/library`,
      captchaToken,
    },
  })
  if (error && !/signups? not allowed|user not found/i.test(error.message))
    throw new Error(friendly(error.message))
}

export async function setNewPassword(password: string): Promise<void> {
  linkProblem = null
  if (authMode === 'fake') {
    if (state.status === 'recovery') set({ status: 'signedIn', account: state.account })
    return
  }
  const { error } = await supabase().auth.updateUser({ password })
  if (error) throw new Error(friendly(error.message))
  const account = state.status === 'recovery' ? state.account : null
  if (account) set({ status: 'signedIn', account })
}

/** The address Google (through Supabase) sends the reader back to: the confirm page, which
 * finishes signing in and goes on to `next`. Where they came from rides along, so a new
 * account can keep it. */
function googleReturn(next: string): string {
  const q = new URLSearchParams({ via: 'google', next: safeNext(next), ...sourceParams() })
  return `${window.location.origin}${CONFIRM_PATH}?${q}`
}

/** Signs in with Google, creating the account the first time. Leaves the page for Google's
 * account picker; the reader comes back signed in on `next`. */
export async function signInWithGoogle(next: string): Promise<void> {
  if (authMode === 'fake') {
    saveFakeProfile({ name: 'Reader Google', providers: ['google'] })
    await fakeSignIn('reader@gmail.example')
    navigate(safeNext(next), true)
    return
  }
  const { error } = await supabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: googleReturn(next) },
  })
  if (error) throw new Error(friendly(error.message))
}

/** Adds Google as a way to sign in to this account. Leaves the page for Google, then comes back
 * to the account page. */
export async function connectGoogle(): Promise<void> {
  if (authMode === 'fake') {
    saveFakeProfile({
      providers: [...new Set([...(fakeProfile().providers ?? ['email']), 'google'])],
    })
    return fakeRefresh()
  }
  const { error } = await supabase().auth.linkIdentity({
    provider: 'google',
    options: { redirectTo: googleReturn('/account') },
  })
  if (error) throw new Error(friendly(error.message))
}

/** Removes Google sign-in. Refused (by Supabase too) when it is the only way in. */
export async function disconnectGoogle(): Promise<void> {
  if (authMode === 'fake') {
    saveFakeProfile({ providers: (fakeProfile().providers ?? []).filter((p) => p !== 'google') })
    return fakeRefresh()
  }
  const sb = supabase()
  const { data, error } = await sb.auth.getUserIdentities()
  if (error) throw new Error(friendly(error.message))
  const identities = data.identities
  const google = identities.find((i) => i.provider === 'google')
  if (!google) return
  if (identities.length < 2)
    throw new Error('Set a password first, so you can still sign in without Google.')
  const { error: unlinkError } = await sb.auth.unlinkIdentity(google)
  if (unlinkError) throw new Error(friendly(unlinkError.message))
  await sb.auth.refreshSession()
}

/** The name shown in the app. Empty clears it. */
export async function setDisplayName(name: string): Promise<void> {
  const value = name.trim().slice(0, 80) || null
  if (authMode === 'fake') {
    saveFakeProfile({ name: value })
    return fakeRefresh()
  }
  const { error } = await supabase().auth.updateUser({ data: { display_name: value } })
  if (error) throw new Error(friendly(error.message))
}

/** Asks to move the account to a new email. Supabase emails a link to confirm it; the address
 * changes once it is opened. */
export async function changeEmail(email: string): Promise<void> {
  if (authMode === 'fake') return
  const { error } = await supabase().auth.updateUser(
    { email },
    { emailRedirectTo: `${window.location.origin}${CONFIRM_PATH}` },
  )
  if (error) throw new Error(friendly(error.message))
}

/** Sets a password: a new one, or the first one for an account made with Google. */
export async function changePassword(password: string): Promise<void> {
  if (authMode === 'fake') {
    saveFakeProfile({ providers: [...new Set([...(fakeProfile().providers ?? []), 'email'])] })
    return fakeRefresh()
  }
  const sb = supabase()
  const { error } = await sb.auth.updateUser({ password })
  if (error) throw new Error(friendly(error.message))
  await sb.auth.refreshSession()
}

/** Signs out on every device, this one included. */
export async function signOutEverywhere(): Promise<void> {
  if (authMode === 'fake') return signOut()
  await dropOfflineCopy()
  await supabase().auth.signOut({ scope: 'global' })
}

export async function signOut(): Promise<void> {
  if (authMode === 'fake') {
    localStorage.removeItem(FAKE_KEY)
    return startFake()
  }
  await dropOfflineCopy()
  await supabase().auth.signOut()
}

/** This browser's copy of the signed-in library goes on sign-out, so the next person on a
 * shared device can't read it. */
async function dropOfflineCopy() {
  if (!repoUser) return
  const { deleteOfflineCopy } = await import('./offlineRepo')
  await deleteOfflineCopy(repoUser)
}

const BILLING = ['trialing', 'active', 'past_due', 'paused']
function stillBills(s: { status: string; cancel_at_period_end: boolean }): boolean {
  return BILLING.includes(s.status) && !s.cancel_at_period_end
}

/** Deletes the account and everything in it: first the kept PDFs (files can only be removed
 * through Storage), then the account itself with its library rows (`delete_my_account`,
 * supabase/migrations). Signs out at the end. */
export async function deleteAccount(): Promise<void> {
  if (authMode === 'fake') {
    localStorage.removeItem(FAKE_KEY)
    return startFake()
  }
  const sb = supabase()
  const { data } = await sb.auth.getUser()
  const id = data.user?.id
  if (!id) throw new Error('Please sign in again first.')
  const { friendlyError } = await import('./cloudRepo')
  // A subscription that still bills must be cancelled first (the database refuses too), and
  // that is checked before any PDF is removed.
  const { data: subs } = await sb.from('subscriptions').select('status, cancel_at_period_end')
  const { data: repeats } = await sb.from('repeat_trials').select('status, cancel_at_period_end')
  if ([...(subs ?? []), ...(repeats ?? [])].some(stillBills))
    throw new Error(friendlyError('SUBSCRIPTION_ACTIVE: '))
  for (;;) {
    const { data: files, error } = await sb.storage.from('book-files').list(id, { limit: 100 })
    if (error) throw new Error(error.message)
    if (!files?.length) break
    const { error: removeError } = await sb.storage
      .from('book-files')
      .remove(files.map((f) => `${id}/${f.name}`))
    if (removeError) throw new Error(removeError.message)
  }
  const { error } = await sb.rpc('delete_my_account')
  if (error) throw new Error(friendlyError(error.message))
  // The account is gone on the server; drop this browser's copy and session too.
  await dropOfflineCopy()
  await sb.auth.signOut({ scope: 'local' })
}

/** The access token for API calls, refreshed when it is about to expire. */
export async function accessToken(): Promise<string | null> {
  if (authMode !== 'supabase' || !client) return null
  const { data } = await client.auth.getSession()
  return data.session?.access_token ?? null
}
