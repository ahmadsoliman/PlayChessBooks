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

export interface Account {
  id: string
  email: string | null
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; account: Account }
  /** Opened from a password-reset email: signed in, and asked for a new password. */
  | { status: 'recovery'; account: Account }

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

/** Where the password-reset email leads: a form for the new password (App.tsx). */
export const RESET_PATH = '/reset-password'

let linkProblem: string | null = null
/** Why the reset link that opened the app didn't work, when it didn't. */
export const resetLinkProblem = () => linkProblem

const LINK_FAILED =
  'This reset link didn’t work. It may have expired or been used already, or it was opened in ' +
  'a different browser from the one you asked for it in. Send yourself a new link below.'

function reportLinkProblem(message: string) {
  linkProblem = message
  set({ ...state }) // a new snapshot, so the screens read the problem
}

interface ResetLink {
  tokenHash: string | null
  code: string | null
  error: string | null
}

/** The parts of a password-reset link in the address, on the reset page only. Two kinds of link
 * reach it: `?token_hash=…&type=recovery` (our email template, docs/accounts.md: works in any
 * browser) and Supabase's default `?code=…` (PKCE: works only in the browser that asked for it). A
 * link that failed on Supabase's side arrives with `error_code` in the query or the hash. */
function readResetLink(): ResetLink | null {
  if (window.location.pathname.replace(/\/+$/, '') !== RESET_PATH) return null
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const get = (key: string) => query.get(key) ?? hash.get(key)
  const link = {
    tokenHash: query.get('type') === 'recovery' ? query.get('token_hash') : null,
    code: query.get('code'),
    error: get('error_code') ?? get('error_description') ?? get('error'),
  }
  return link.tokenHash || link.code || link.error ? link : null
}

/** Takes the one-time token out of the address, so a reload or a shared screenshot can't reuse it. */
function clearResetLink() {
  window.history.replaceState(window.history.state, '', RESET_PATH)
}

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => state,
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
  const link = readResetLink()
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
    const account = { id: user.id, email: user.email ?? null }
    if (event === 'PASSWORD_RECOVERY') set({ status: 'recovery', account })
    else if (state.status !== 'recovery' || event === 'USER_UPDATED') {
      set({ status: 'signedIn', account })
    }
  })
  if (link) await openResetLink(sb, link)
}

async function openResetLink(sb: SupabaseClient, link: ResetLink) {
  // supabase-js reads a `?code=` link by itself (detectSessionInUrl); this waits for it.
  const { error: initError } = await sb.auth.initialize()
  if (link.tokenHash) {
    clearResetLink()
    // Signs in and sends PASSWORD_RECOVERY, which opens the new-password form.
    const { error } = await sb.auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' })
    if (error) reportLinkProblem(LINK_FAILED)
    return
  }
  clearResetLink()
  if (link.error || initError) reportLinkProblem(LINK_FAILED)
}

// ---- Stand-in for the e2e tests ------------------------------------------------------------

const FAKE_KEY = 'pcb-e2e-account'

async function startFake(resetLink: ResetLink | null = null) {
  if (resetLink?.tokenHash) {
    // A stand-in reset link: signs in its account and asks for a new password.
    clearResetLink()
    localStorage.setItem(FAKE_KEY, localStorage.getItem(FAKE_KEY) ?? 'reader@example.com')
    const { localRepo } = await import('./localRepo')
    setRepo(localRepo)
    return set({
      status: 'recovery',
      account: { id: 'e2e-user', email: localStorage.getItem(FAKE_KEY) },
    })
  }
  if (resetLink) {
    clearResetLink()
    linkProblem = LINK_FAILED
  }
  const email = localStorage.getItem(FAKE_KEY)
  const { localRepo } = await import('./localRepo')
  setRepo(email ? localRepo : null)
  set(email ? { status: 'signedIn', account: { id: 'e2e-user', email } } : { status: 'signedOut' })
}

function fakeSignIn(email: string): Promise<void> {
  localStorage.setItem(FAKE_KEY, email)
  return startFake()
}

// ---- What the screens call -----------------------------------------------------------------

/** Restores the saved session (once). The app waits for it before showing a screen. */
export function startAuth(): Promise<void> {
  started ??= (async () => {
    if (authMode === 'fake') return startFake(readResetLink())
    if (authMode === 'unconfigured') return set({ status: 'signedOut' })
    try {
      await startSupabase()
    } catch {
      set({ status: 'signedOut' })
    }
  })()
  return started
}

/** Supabase's messages, in the app's words where they're unclear. */
function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match.'
  if (/email not confirmed/i.test(message))
    return 'Please confirm your email first: open the link we sent you.'
  if (/already registered/i.test(message)) return 'There is already an account with this email.'
  if (/captcha/i.test(message)) return 'Please complete the check above, then try again.'
  return message
}

/** `captchaToken`: from the Turnstile check, when it is turned on (components/Turnstile). */
export async function signIn(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<void> {
  if (authMode === 'fake') return fakeSignIn(email)
  const { error } = await supabase().auth.signInWithPassword({
    email,
    password,
    options: { captchaToken },
  })
  if (error) throw new Error(friendly(error.message))
}

/** Creates the account. Returns true when the user must confirm their email first. */
export async function signUp(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<boolean> {
  if (authMode === 'fake') {
    await fakeSignIn(email)
    return false
  }
  const { data, error } = await supabase().auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${window.location.origin}/library`, captchaToken },
  })
  if (error) throw new Error(friendly(error.message))
  return !data.session
}

export async function sendPasswordReset(email: string, captchaToken?: string): Promise<void> {
  if (authMode === 'fake') return
  const { error } = await supabase().auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}${RESET_PATH}`,
    captchaToken,
  })
  if (error) throw new Error(friendly(error.message))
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
  if (error) throw new Error(error.message)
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
