// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { moveItem, removeItem, selectedAfterMove, selectedAfterRemove } from './parts'

describe('lesson parts', () => {
  it('moves a part earlier or later, never off the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
  })

  it('removes a part', () => {
    expect(removeItem(['a', 'b', 'c'], 1)).toEqual(['a', 'c'])
  })

  it('keeps the same part selected', () => {
    expect(selectedAfterMove(1, 1, 1, 3)).toBe(2) // the selected part itself moved
    expect(selectedAfterMove(1, 2, -1, 3)).toBe(2) // another part moved before it
    expect(selectedAfterMove(1, 0, 1, 3)).toBe(0) // another part moved after it
    expect(selectedAfterMove(0, 1, 1, 3)).toBe(0)
    expect(selectedAfterRemove(2, 0, 3)).toBe(1)
    expect(selectedAfterRemove(2, 2, 3)).toBe(1)
    expect(selectedAfterRemove(0, 1, 3)).toBe(0)
  })
})
