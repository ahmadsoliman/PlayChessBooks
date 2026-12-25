// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/bishop-vs-pawns.lesson.json'
import { getLesson, saveLesson } from '../lib/library'
import { localRepo } from '../lib/localRepo'
import { setRepo } from '../lib/repo'
import { useFixes } from '../store/fixes'
import { useLesson } from '../store/lessonStore'
import type { Lesson } from '../types/lesson'
import { LessonTitle } from './LessonTitle'

const lesson = { ...(fixture as Lesson), id: 'mine', title: 'Old name' }

beforeEach(async () => {
  await saveLesson(lesson)
  useLesson.getState().load(lesson)
})
afterEach(() => {
  cleanup()
  setRepo(localRepo)
  useFixes.setState({ done: null, problem: null })
})

const edit = async (text: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Old name' }))
  // The old name is selected, so typing replaces it.
  await userEvent.keyboard(text)
}
const saved = async () => (await getLesson('mine'))!.title

describe('LessonTitle', () => {
  it('saves a new name on Enter', async () => {
    render(<LessonTitle />)
    await edit('  New name {Enter}')
    expect(screen.getByRole('heading', { name: 'New name' })).toBeTruthy()
    await waitFor(async () => expect(await saved()).toBe('New name'))
  })

  it('saves on a click elsewhere', async () => {
    render(
      <>
        <LessonTitle />
        <p>Elsewhere</p>
      </>,
    )
    await edit('New name')
    await userEvent.click(screen.getByText('Elsewhere'))
    expect(screen.getByRole('heading', { name: 'New name' })).toBeTruthy()
    await waitFor(async () => expect(await saved()).toBe('New name'))
  })

  it('keeps the old name on Escape, and when the field is left empty', async () => {
    render(<LessonTitle />)
    await edit('New name{Escape}')
    expect(screen.getByRole('heading', { name: 'Old name' })).toBeTruthy()
    await edit('{Backspace}{Enter}')
    expect(screen.getByRole('heading', { name: 'Old name' })).toBeTruthy()
    expect(await saved()).toBe('Old name')
  })

  it('goes back to the old name and says so when it could not be saved', async () => {
    setRepo({ ...localRepo, changeLesson: () => Promise.reject(new Error('offline')) })
    render(<LessonTitle />)
    await edit('New name{Enter}')
    expect((await screen.findByRole('alert')).textContent).toContain('Not renamed')
    expect(screen.getByRole('heading', { name: 'Old name' })).toBeTruthy()
  })

  it('undoing a fixed move does not bring the old name back', async () => {
    useFixes.setState({ done: { before: lesson, text: 'Fixed' } })
    render(<LessonTitle />)
    await edit('New name{Enter}')
    expect(useFixes.getState().done?.before.title).toBe('New name')
  })

  it('has nothing to rename in a lesson that is not in the library', () => {
    useLesson.getState().load({ ...lesson, id: 'sample' })
    render(<LessonTitle />)
    expect(screen.getByRole('heading', { name: 'Old name' })).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
