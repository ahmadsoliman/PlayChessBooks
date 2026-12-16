// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { localRepo } from '../../lib/localRepo'
import { setRepo, type Repo } from '../../lib/repo'
import type { Lesson } from '../../types/lesson'
import { LibraryScreen } from './LibraryScreen'

/** The browser library, but listing lessons waits until the test says so. */
function slowRepo() {
  let settle!: { ok: (l: Lesson[]) => void; fail: (e: Error) => void }
  const repo: Repo = {
    ...localRepo,
    listLessons: () => new Promise((ok, fail) => (settle = { ok, fail })),
  }
  return { repo, settle: () => settle }
}

const show = () => render(<LibraryScreen />)

afterEach(() => {
  cleanup()
  setRepo(localRepo)
})

describe('LibraryScreen loading', () => {
  it('shows placeholders, not "No lessons yet", until the lessons load', async () => {
    const slow = slowRepo()
    setRepo(slow.repo)
    show()
    expect(await screen.findByTestId('library-loading')).toBeTruthy()
    expect(screen.queryByText('No lessons yet')).toBeNull()

    slow.settle().ok([])
    expect(await screen.findByText('No lessons yet')).toBeTruthy()
    expect(screen.queryByTestId('library-loading')).toBeNull()
  })

  it('says so when the lessons fail to load, and can try again', async () => {
    const slow = slowRepo()
    setRepo(slow.repo)
    show()
    await screen.findByTestId('library-loading')
    slow.settle().fail(new Error('boom'))
    expect(await screen.findByText('Couldn’t load your lessons.')).toBeTruthy()
    expect(screen.queryByText('No lessons yet')).toBeNull()

    setRepo(localRepo)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByText('No lessons yet')).toBeTruthy())
  })
})
