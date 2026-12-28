// SPDX-License-Identifier: GPL-3.0-or-later
import { Suspense } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLesson } from '../lib/library'
import { localRepo } from '../lib/localRepo'
import { setRepo } from '../lib/repo'
import { useLesson } from '../store/lessonStore'
import { LessonRoute } from './LessonRoute'

vi.mock('./LessonScreen', () => ({ LessonScreen: () => <p>The lesson</p> }))
vi.mock('./MiniBoard', () => ({ MiniBoard: () => null }))

const show = (id: string) =>
  render(
    <Suspense>
      <LessonRoute id={id} />
    </Suspense>,
  )

// Signed out: there is no library to look in.
beforeEach(() => setRepo(null))
afterEach(() => {
  cleanup()
  setRepo(localRepo)
})

describe('LessonRoute, signed out', () => {
  it('opens a famous game', async () => {
    show('game-opera-game')
    expect(await screen.findByText('The lesson')).toBeTruthy()
    expect(useLesson.getState().lesson?.id).toBe('game-opera-game')
  })

  // /games/undefined/play used to stay blank, with an unhandled "Please sign in" error.
  it.each(['game-undefined', 'game-no-such-game', 'game-'])(
    'says that %s is not a game and links to the games there are',
    async (id) => {
      show(id)
      expect(await screen.findByText('We couldn’t find that game.')).toBeTruthy()
      expect(screen.getByRole('link', { name: 'See them all' }).getAttribute('href')).toBe('/games')
    },
  )

  it('says that a lesson is not in the library', async () => {
    show('some-lesson')
    expect(await screen.findByText('This lesson is not in your library.')).toBeTruthy()
  })
})

describe('getLesson', () => {
  it('rejects when nobody is signed in, instead of throwing past a catch', async () => {
    await expect(getLesson('some-lesson').catch(() => 'caught')).resolves.toBe('caught')
  })
})
