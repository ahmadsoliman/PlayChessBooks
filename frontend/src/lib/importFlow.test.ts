// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { START_POSITION } from './boardEdit'
import { boardUnreadable, importReducer, START, type ImportPhase } from './importFlow'

const FEN = '8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1'
const read = { fen: FEN, lowConfidence: ['d5'], flipped: false, sideKnown: true }

describe('import flow', () => {
  it('goes from reading the board to the review, then to reading the text', () => {
    const review = importReducer(START, { type: 'boardRead', read })
    expect(review).toMatchObject({ kind: 'review', unsure: ['d5'], sideKnown: true })
    const working = importReducer(review, { type: 'readText' })
    expect(working).toEqual({ kind: 'working', step: null })
    expect(importReducer(working, { type: 'step', step: 'text' })).toEqual({
      kind: 'working',
      step: 'text',
    })
  })

  it('the PDF marker decides the side when the server could not', () => {
    const unsure = { ...read, sideKnown: false, fen: FEN.replace(' b ', ' w ') }
    const p = importReducer(START, { type: 'boardRead', read: unsure, sideHint: 'b' })
    expect(p).toMatchObject({ kind: 'review', sideKnown: true, position: { turn: 'b' } })
    // A marker the server read wins.
    const q = importReducer(START, {
      type: 'boardRead',
      read: { ...read, fen: FEN.replace(' b ', ' w ') },
      sideHint: 'b',
    })
    expect(q).toMatchObject({ position: { turn: 'w' } })
  })

  it('a puzzle’s page decides who moves, over the board', () => {
    const p = importReducer(START, { type: 'boardRead', read, side: 'w' })
    expect(p).toMatchObject({ kind: 'review', sideKnown: true, position: { turn: 'w' } })
  })

  it('a board that can’t be read is set up by hand, from the starting position', () => {
    const unread = { kind: 'review', position: START_POSITION, read: null, unread: true }
    const p = importReducer(START, { type: 'setUp', unread: true })
    expect(p).toMatchObject(unread)
    // The note stays while the board is being set up.
    const position = { ...START_POSITION, turn: 'b' as const }
    expect(importReducer(p, { type: 'edit', position })).toMatchObject({ position, unread: true })
    // An answer that is not a position counts as a board that can't be read.
    expect(
      importReducer(START, { type: 'boardRead', read: { ...read, fen: 'nonsense' } }),
    ).toMatchObject(unread)
  })

  it('only errors about reading the board lead to the editor', () => {
    for (const code of ['BOARD_INVALID', 'BOARD_NOT_FOUND', 'MODEL_MISSING', 'TIMEOUT'])
      expect(boardUnreadable(code)).toBe(true)
    for (const code of ['RATE_LIMITED', 'AUTH_REQUIRED', 'BAD_IMAGE', 'NETWORK', 'NO_ACCESS'])
      expect(boardUnreadable(code)).toBe(false)
  })

  it('a selection without a board can go on from a position set up by hand', () => {
    const none = importReducer(START, { type: 'noBoard' })
    expect(none).toEqual({ kind: 'no-board' })
    const byHand = importReducer(none, { type: 'setUp' })
    // Nothing was read, so there is nothing to go back to.
    expect(byHand).toMatchObject({ kind: 'review', position: START_POSITION, read: null })
    const position = { ...START_POSITION, turn: 'b' as const }
    expect(importReducer(byHand, { type: 'edit', position })).toMatchObject({ position })
    // Cancelling the reading brings the choice back.
    expect(importReducer({ kind: 'working', step: null }, { type: 'restore', phase: none })).toBe(
      none,
    )
  })

  it('edits only change the board under review', () => {
    const review = importReducer(START, { type: 'boardRead', read }) as Extract<
      ImportPhase,
      { kind: 'review' }
    >
    const position = { ...review.position, turn: 'w' as const }
    expect(importReducer(review, { type: 'edit', position })).toMatchObject({ position })
    expect(importReducer(START, { type: 'edit', position })).toBe(START)
    expect(importReducer(review, { type: 'step', step: 'tree' })).toBe(review)
  })

  it('a failure keeps the position, and cancel goes back to the review', () => {
    const review = importReducer(START, { type: 'boardRead', read })
    const err = { code: 'TIMEOUT', message: 'Too long', detail: {} }
    expect(
      importReducer(
        { kind: 'working', step: 'text' },
        { type: 'failed', error: err, startFen: FEN },
      ),
    ).toEqual({
      kind: 'error',
      error: err,
      startFen: FEN,
    })
    expect(
      importReducer({ kind: 'working', step: 'text' }, { type: 'restore', phase: review }),
    ).toBe(review)
  })
})
