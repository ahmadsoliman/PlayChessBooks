// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAGE_LAYER, RegionMenu } from './RegionMenu'

const onClose = vi.fn()
const onSave = vi.fn()
const inMenu = vi.fn()

function Screen({ adjusting = false }) {
  return (
    <>
      <header>Header</header>
      <input aria-label="Page" />
      <div {...{ [PAGE_LAYER]: true }}>
        <button>Border</button>
        <RegionMenu
          spot={{ id: 'p1-r1', page: 1, part: 0, x: 0.5, y: 0.5 }}
          label="Lesson"
          width={600}
          area={() => ({ left: 0, top: 0, right: 600, bottom: 800 })}
          onSave={adjusting ? onSave : undefined}
          onClose={onClose}
        >
          <button onClick={inMenu}>In the menu</button>
        </RegionMenu>
      </div>
    </>
  )
}
const press = (key: string, on: Element = document.body, more = {}) =>
  fireEvent.keyDown(on, { key, ...more })

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('the menu of a border', () => {
  it('closes on a press outside the book and on Escape; a press on a page is left to the page', () => {
    render(<Screen />)
    fireEvent.pointerDown(screen.getByText('In the menu'))
    fireEvent.pointerDown(screen.getByText('Border'))
    press('Enter')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.pointerDown(screen.getByText('Header'))
    expect(onClose).toHaveBeenCalledTimes(1)
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('while the border is adjusted: Enter saves, Escape leaves it, a press outside does nothing', () => {
    render(<Screen adjusting />)
    fireEvent.pointerDown(screen.getByText('Header'))
    expect(onClose).not.toHaveBeenCalled()
    // On the border's own button too, which Enter would press.
    expect(press('Enter', screen.getByText('Border'))).toBe(false)
    expect(onSave).toHaveBeenCalledTimes(1)
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('leaves Enter to its own buttons and to fields, and ignores a key held down', () => {
    render(<Screen adjusting />)
    expect(press('Enter', screen.getByText('In the menu'))).toBe(true)
    expect(press('Enter', screen.getByLabelText('Page'))).toBe(true)
    press('Enter', document.body, { repeat: true })
    expect(onSave).not.toHaveBeenCalled()
  })
})
