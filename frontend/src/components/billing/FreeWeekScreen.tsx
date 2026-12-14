// SPDX-License-Identifier: GPL-3.0-or-later
// Shown instead of the app to a signed-in account without access (never started, or the plan
// ended). The account page, pricing and the reader's own data stay open.
import { useState } from 'react'
import { exportAll } from '../../lib/library'
import { useAccess } from '../../lib/billing'
import { Link, TopBar } from '../TopBar'
import { PlanCard } from './PlanCard'

const BUTTON =
  'rounded-full border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-hover'

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export function FreeWeekScreen() {
  const access = useAccess()
  const lapsed =
    access.status === 'ready' &&
    (access.access.status === 'canceled' || access.access.status === 'past_due')
  const [message, setMessage] = useState<string | null>(null)

  const onBackup = async () => {
    try {
      const data = await exportAll()
      download(`playchessbooks-${data.exportedAt.slice(0, 10)}.json`, JSON.stringify(data))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not export your lessons.')
    }
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <TopBar />
      <main className="mx-auto grid max-w-5xl items-start gap-10 px-4 pt-10 pb-16 sm:px-5 md:grid-cols-[1fr_minmax(0,26rem)]">
        <section>
          <h1 className="font-book text-4xl font-semibold tracking-tight">
            {lapsed ? 'Welcome back' : 'Start your free week'}
          </h1>
          <p className="mt-4 max-w-prose text-lg leading-relaxed text-ink-soft">
            {lapsed
              ? 'Your plan has ended, but your lessons and books are safe in your account. Start again to study them and read new pages.'
              : 'Your account is ready. Start the free week to bring your chess books to life: every feature, no charge for 7 days.'}
          </p>
          {lapsed && (
            <div className="mt-6 flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={onBackup}>
                Download a backup of my lessons
              </button>
              <Link to="/account" className={BUTTON}>
                Account settings
              </Link>
            </div>
          )}
          {message && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {message}
            </p>
          )}
          <p className="mt-6 text-sm text-ink-soft">
            Questions first? See{' '}
            <Link to="/pricing" className="text-link underline">
              pricing
            </Link>{' '}
            or try the{' '}
            <Link to="/sample" className="text-link underline">
              sample lesson
            </Link>
            .
          </p>
        </section>
        <PlanCard startLabel={lapsed ? 'Start again' : 'Start your free week'} trial={!lapsed} />
      </main>
    </div>
  )
}
