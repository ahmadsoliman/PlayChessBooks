// SPDX-License-Identifier: GPL-3.0-or-later
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { previewProps, setMovePreviewOn } from '../lib/movePreview'
import { MovePreview } from './MovePreview'

vi.mock('./MiniBoard', () => ({ MiniBoard: () => null }))

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const hover = () =>
  fireEvent(
    screen.getByText('Ke7'),
    Object.assign(new MouseEvent('pointermove', { bubbles: true, clientX: 50, clientY: 50 }), {
      pointerType: 'mouse',
    }),
  )

describe('MovePreview', () => {
  it('follows the setting at once: off hides the board, on brings it back', () => {
    render(
      <>
        <button {...previewProps('8/8/8/8/8/8/8/K6k b - - 0 1')}>Ke7</button>
        <MovePreview orientation="white" />
      </>,
    )
    hover()
    expect(screen.queryByTestId('move-preview')).not.toBeNull()

    act(() => setMovePreviewOn(false))
    expect(screen.queryByTestId('move-preview')).toBeNull()
    hover()
    expect(screen.queryByTestId('move-preview')).toBeNull()

    act(() => setMovePreviewOn(true))
    expect(screen.queryByTestId('move-preview')).toBeNull()
    hover()
    expect(screen.queryByTestId('move-preview')).not.toBeNull()
  })
})
