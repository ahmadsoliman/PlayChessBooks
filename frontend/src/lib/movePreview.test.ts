// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  movePreviewOn,
  previewPlace,
  previewProps,
  previewTarget,
  setMovePreviewOn,
} from './movePreview'

describe('move preview', () => {
  it('finds the move under the pointer, from a child element too', () => {
    const btn = document.createElement('button')
    Object.entries(previewProps('8/8/8/8/8/8/8/K6k b - - 0 1', 'a2a1')).forEach(([k, v]) =>
      btn.setAttribute(k, String(v)),
    )
    const inner = document.createElement('span')
    btn.append(inner)
    expect(previewTarget(inner)).toEqual({ fen: '8/8/8/8/8/8/8/K6k b - - 0 1', move: 'a2a1' })
    expect(previewTarget(document.createElement('p'))).toBeNull()
    expect(previewProps(null)).toEqual({})
  })

  it('puts the board under the pointer, on screen, and above it near the bottom', () => {
    const view = { width: 800, height: 600 }
    expect(previewPlace(400, 100, 180, view)).toEqual({ left: 310, top: 118 })
    expect(previewPlace(5, 100, 180, view).left).toBe(8)
    expect(previewPlace(795, 100, 180, view).left).toBe(612)
    expect(previewPlace(400, 550, 180, view).top).toBe(550 - 18 - 180)
  })
})

describe('the move preview setting', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('is on until turned off, and the choice is saved', () => {
    expect(movePreviewOn()).toBe(true)
    setMovePreviewOn(false)
    expect(movePreviewOn()).toBe(false)
    expect(localStorage.getItem('pcb-move-preview')).toBe('off')
    setMovePreviewOn(true)
    expect(movePreviewOn()).toBe(true)
  })

  it('keeps the choice for this page when the browser refuses to store it', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('refused', 'QuotaExceededError')
    })
    setMovePreviewOn(false)
    expect(movePreviewOn()).toBe(false)
    setItem.mockRestore()
    setMovePreviewOn(true)
    expect(movePreviewOn()).toBe(true)
  })
})
