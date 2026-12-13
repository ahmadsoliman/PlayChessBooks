// SPDX-License-Identifier: GPL-3.0-or-later
// The signed-in account: sign out, or delete the account and everything in it.
import { useState, type FormEvent } from 'react'
import { deleteAccount, signOut, useAuth } from '../lib/auth'
import { navigate } from '../lib/router'
import { Link, TopBar } from './TopBar'

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-hover'
const DANGER =
  'rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60'
const CONFIRM = 'delete'

export function AccountScreen() {
  const auth = useAuth()
  const email = auth.status === 'signedIn' ? auth.account.email : null
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onDelete = async (e: FormEvent) => {
    e.preventDefault()
    if (typed.trim().toLowerCase() !== CONFIRM) return
    setBusy(true)
    setError(null)
    try {
      await deleteAccount()
      navigate('/', true)
    } catch (err) {
      setError(
        `Your account could not be deleted: ${err instanceof Error ? err.message : 'unknown error'}. Please try again.`,
      )
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto max-w-xl space-y-10 px-4 pt-8 pb-12 sm:px-5">
        <section>
          <h1 className="font-book text-3xl font-semibold tracking-tight">Your account</h1>
          {email && <p className="mt-2 text-ink-soft">Signed in as {email}.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              onClick={() => void signOut().then(() => navigate('/'))}
            >
              Sign out
            </button>
            <Link to="/library" className={BUTTON}>
              Export a backup from the library
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-line p-5">
          <h2 className="font-book text-xl font-semibold">Delete your account</h2>
          <p className="mt-2 leading-relaxed text-ink-soft">
            This deletes your account, every lesson, group and book in your library, and the PDFs
            you kept, right away. It can’t be undone, so export a backup first if you may want your
            lessons later.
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
                className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-base text-ink"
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
        </section>
      </main>
    </div>
  )
}
