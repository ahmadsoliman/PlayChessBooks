// SPDX-License-Identifier: GPL-3.0-or-later
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTour } from '../../store/tourStore'
import { Tour } from './Tour'

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ status: 'signedOut' }) }))
// Each test is a reader who has seen nothing yet.
const seen = vi.hoisted(() => ({ tours: new Set<string>() }))
vi.mock('../../lib/tour', async (original) => ({
  ...(await original<typeof import('../../lib/tour')>()),
  tourSeen: (id: string) => Promise.resolve(seen.tours.has(id)),
  markTourSeen: (id: string) => {
    seen.tours.add(id)
    return Promise.resolve()
  },
}))

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom lays nothing out and has no modal dialogs.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 100, top: 100, right: 300, bottom: 150, width: 200, height: 50 }) as DOMRect,
  )
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(() => {
  cleanup()
  seen.tours.clear()
  useTour.setState({ running: null, asked: null })
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const title = () => screen.queryByRole('heading')?.textContent

const Things = ({ names }: { names: string[] }) => (
  <>
    {names.map((n) => (
      <div key={n} data-tour={n} />
    ))}
  </>
)

describe('Tour', () => {
  it('opens the first time only, and Skip is for good', async () => {
    const screenOf = () => (
      <>
        <Things names={['board', 'moves']} />
        <Tour id="study" ready />
      </>
    )
    render(screenOf())
    await wait(600)
    expect(title()).toBe('Find the book’s next move')
    expect(useTour.getState().running).toBe('study')
    press('Skip')
    expect(title()).toBeUndefined()
    expect(useTour.getState().running).toBeNull()
    cleanup()
    render(screenOf())
    await wait(2000)
    expect(title()).toBeUndefined()
    // "Take the tour" on the "?" sheet opens it again.
    act(() => useTour.getState().ask('study'))
    await wait(300)
    expect(title()).toBe('Find the book’s next move')
  })

  it('remembers at the press, before the browser says that the dialog has closed', async () => {
    // As in a browser, which tells it later: a page reloaded right after Skip never hears it.
    HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
    for (const end of [
      () => press('Skip'),
      () => fireEvent(screen.getByTestId('tour'), new Event('cancel', { cancelable: true })), // Escape
    ]) {
      seen.tours.clear()
      render(
        <>
          <Things names={['board', 'moves']} />
          <Tour id="study" ready />
        </>,
      )
      await wait(600)
      expect(seen.tours.size).toBe(0)
      end()
      expect(seen.tours.has('study')).toBe(true)
      cleanup()
    }
  })

  it('waits until the screen is ready and shows what the first step is about', async () => {
    const at = (ready: boolean, names: string[]) => (
      <>
        <Things names={names} />
        <Tour id="study" ready={ready} />
      </>
    )
    const { rerender } = render(at(false, ['board']))
    await wait(2000)
    expect(title()).toBeUndefined()
    rerender(at(true, []))
    await wait(2000)
    expect(title()).toBeUndefined()
    rerender(at(true, ['board']))
    await wait(1000)
    expect(title()).toBe('Find the book’s next move')
  })

  it('leaves out the steps whose things are not there, and counts the others', async () => {
    render(
      <>
        <Things names={['board', 'moves']} />
        <Tour id="study" ready />
      </>,
    )
    await wait(600)
    expect(screen.getByText('1 of 2')).toBeTruthy()
    press('Next')
    expect(title()).toBe('Go through the moves')
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
    press('Back')
    expect(title()).toBe('Find the book’s next move')
    press('Next')
    press('Done')
    expect(title()).toBeUndefined()
    expect(seen.tours.has('study')).toBe(true)
  })

  it('in a book without lessons yet, says what will come, and follows a border that appears', async () => {
    const onStep = vi.fn()
    const at = (names: string[]) => (
      <>
        <Things names={names} />
        <Tour id="book" ready onStep={onStep} />
      </>
    )
    const { rerender } = render(at(['draw']))
    await wait(600)
    expect(screen.getByText(/^As you scroll/)).toBeTruthy()
    expect(screen.queryByTestId('tour-lit')).toBeNull()
    rerender(at(['draw', 'border']))
    await wait(100)
    expect(screen.queryByText(/^As you scroll/)).toBeNull()
    expect(screen.getAllByTestId('tour-lit')).toHaveLength(1)
    press('Next')
    expect(onStep).toHaveBeenLastCalledWith('fix')
    press('Skip')
    expect(onStep).toHaveBeenLastCalledWith(null)
  })

  it('leaving the screen in the middle is not the end of it', async () => {
    render(
      <>
        <Things names={['board']} />
        <Tour id="study" ready />
      </>,
    )
    await wait(600)
    expect(title()).toBeTruthy()
    cleanup()
    expect(useTour.getState().running).toBeNull()
    expect(seen.tours.size).toBe(0)
  })
})
