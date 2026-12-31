// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, dayKey, emptyRecord, lessonKey, type StudyRecord } from '../../lib/study'
import { useStudy } from '../../store/studyStore'
import { StudyEndLine, StudySummary } from './StudyRecord'

const today = dayKey()

/** Lessons on today and the two days before; streak 3. */
function record(): StudyRecord {
  const rec = emptyRecord()
  for (const [n, ids] of [
    [2, ['a']],
    [1, ['b']],
    [0, ['c', 'd']],
  ] as const)
    rec.days[addDays(today, n)] = { lessons: ids.map(lessonKey), found: 0, retries: 0 }
  rec.badges['first-lesson'] = addDays(today, 2)
  rec.badges['streak-3'] = today
  rec.prefs = { goal: 3, hidden: false, at: '2026-12-31T00:00:00Z' }
  return rec
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('pcb-study:guest', JSON.stringify(record()))
  useStudy.setState({ rec: null, fresh: null })
})
afterEach(cleanup)

describe('StudySummary', () => {
  it('shows the streak, the week, the goal and the badges', async () => {
    render(<StudySummary />)
    expect((await screen.findByTestId('study-streak')).textContent).toBe('3')
    expect(screen.getByText('days in a row')).toBeTruthy()
    expect(screen.getByTestId('study-goal').textContent).toContain('2 of 3 lessons')
    expect(
      screen.getByRole('progressbar', { name: 'Today’s goal' }).getAttribute('aria-valuenow'),
    ).toBe('2')
    expect(screen.getByTestId('open-badges').textContent).toContain('2 of 11 badges')
    expect(screen.getByLabelText('Last 7 days: studied on 3 days')).toBeTruthy()
  })

  it('says only what was done once a streak has ended', async () => {
    const rec = emptyRecord()
    rec.days[addDays(today, 5)] = { lessons: ['a'], found: 0, retries: 0 }
    rec.days[addDays(today, 4)] = { lessons: ['b'], found: 0, retries: 0 }
    localStorage.setItem('pcb-study:guest', JSON.stringify(rec))
    render(<StudySummary />)
    expect((await screen.findByTestId('study-streak')).textContent).toBe(
      'Best streak: 2 days. A lesson today starts a new one.',
    )
  })

  it('hides everything from its menu', async () => {
    render(<StudySummary />)
    await screen.findByTestId('study-summary')
    await userEvent.click(screen.getByRole('button', { name: /Daily goal/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Hide streak, goal and badges' }))
    await waitFor(() => expect(screen.queryByTestId('study-summary')).toBeNull())
    expect(JSON.parse(localStorage.getItem('pcb-study:guest')!).prefs.hidden).toBe(true)
  })

  it('changes the daily goal', async () => {
    render(<StudySummary />)
    await screen.findByTestId('study-summary')
    await userEvent.click(screen.getByRole('button', { name: /Daily goal/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'No goal' }))
    await waitFor(() =>
      expect(screen.getByTestId('study-goal').textContent).toBe('Today: 2 lessons'),
    )
  })

  it('stays away on a free book’s page until there is a record', async () => {
    localStorage.clear()
    render(<StudySummary quiet />)
    await waitFor(() => expect(useStudy.getState().rec).not.toBeNull())
    expect(screen.queryByTestId('study-summary')).toBeNull()
  })
})

describe('StudyEndLine', () => {
  it('shows today’s count, the streak and the badges this lesson earned', async () => {
    useStudy.getState().addFresh('d', ['streak-3'])
    render(<StudyEndLine lessonId="d" />)
    expect((await screen.findByTestId('study-end-line')).textContent).toContain(
      'Today: 2 of 3 lessons. 3 days in a row.',
    )
    expect(screen.getByTestId('new-badge').textContent).toContain('Three days')
  })

  it('waits until the lesson is in the record', async () => {
    render(<StudyEndLine lessonId="not-yet" />)
    await waitFor(() => expect(useStudy.getState().rec).not.toBeNull())
    expect(screen.queryByTestId('study-end-line')).toBeNull()
  })
})

vi.mock('../../lib/auth', async (load) => ({
  ...(await load<typeof import('../../lib/auth')>()),
  getAuth: () => ({ status: 'signedOut' }),
  useAuth: () => ({ status: 'signedOut' }),
}))
