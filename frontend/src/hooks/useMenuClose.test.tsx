// SPDX-License-Identifier: GPL-3.0-or-later
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useMenuClose } from './useMenuClose'

function Menu() {
  const menu = useRef<HTMLDetailsElement>(null)
  useMenuClose(menu)
  return (
    <>
      <details ref={menu} data-testid="menu">
        <summary>More</summary>
        <button>Inside</button>
      </details>
      <div onPointerDown={(e) => e.nativeEvent.stopPropagation()}>Board</div>
    </>
  )
}

const menu = () => screen.getByTestId<HTMLDetailsElement>('menu')

afterEach(cleanup)

describe('useMenuClose', () => {
  it('closes on a press outside, also on something that keeps its events, not inside', () => {
    render(<Menu />)
    menu().open = true
    fireEvent.pointerDown(screen.getByText('Inside'))
    expect(menu().open).toBe(true)
    fireEvent.pointerDown(screen.getByText('Board'))
    expect(menu().open).toBe(false)
  })

  it('closes on Escape, not on other keys', () => {
    render(<Menu />)
    menu().open = true
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(menu().open).toBe(true)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(menu().open).toBe(false)
  })
})
