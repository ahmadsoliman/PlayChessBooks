// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../../fixtures/bishop-vs-pawns.lesson.json'
import { createGroup, saveLesson } from '../../lib/library'
import { loadLibraryView } from '../../lib/librarySort'
import { localRepo } from '../../lib/localRepo'
import { setRepo, type Repo } from '../../lib/repo'
import type { Lesson } from '../../types/lesson'
import { LibraryScreen } from './LibraryScreen'

vi.mock('../MiniBoard', () => ({ MiniBoard: () => null }))
vi.mock('../../lib/share', () => ({ collectionUrl: () => Promise.resolve('') }))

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

describe('done lessons', () => {
  it('can be marked done by hand and hidden, without looking lost', async () => {
    const group = await createGroup('Endgames')
    for (const title of ['First', 'Second'])
      await saveLesson({ ...(fixture as Lesson), id: title, title, groupId: group.id })
    show()
    const section = within(await screen.findByRole('region', { name: 'Endgames' }))
    const card = (title: string) => section.queryByRole('listitem', { name: title })

    // Hiding with nothing done changes nothing.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide done' }))
    expect(card('First')).toBeTruthy()
    expect(section.queryByTestId('done-hidden')).toBeNull()

    // Marked done, it leaves the cards; the group still counts it and says it is hidden.
    await userEvent.click(within(card('First')!).getByText('More'))
    await userEvent.click(within(card('First')!).getByRole('button', { name: 'Mark as done' }))
    await waitFor(() => expect(card('First')).toBeNull())
    expect(card('Second')).toBeTruthy()
    expect(section.getByTestId('done-hidden').textContent).toBe('1 done lesson hidden')
    expect(section.getByRole('heading', { name: 'Endgames 2' })).toBeTruthy()
    expect((await loadLibraryView()).hideDone).toBe(true)

    // A search finds it all the same.
    const search = screen.getByRole('searchbox', { name: 'Search lessons' })
    await userEvent.type(search, 'First')
    expect(card('First')).toBeTruthy()
    await userEvent.clear(search)
    expect(card('First')).toBeNull()

    // Shown again, it can be marked as not done.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide done' }))
    const first = within(card('First')!)
    expect(first.getByTestId('progress-pill').textContent).toContain('Done')
    await userEvent.click(first.getByText('More'))
    await userEvent.click(first.getByRole('button', { name: 'Mark as not done' }))
    await waitFor(() => expect(first.getByTestId('progress-pill').textContent).toBe('Started'))
  })
})
