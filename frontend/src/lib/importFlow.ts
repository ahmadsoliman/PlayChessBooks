// SPDX-License-Identifier: GPL-3.0-or-later
// The import flow as a small state machine (PRD §5.1, §22.3, §24.4): read the board, let the
// user review it, then read the text from the confirmed position. Photos and PDF regions
// both go through it.
import type { BoardRead, JobError, JobStep } from './api'
import { parseFen, START_POSITION, type EditorPosition } from './boardEdit'
import type { Box } from './boardPhoto'

export type ImportPhase =
  | { kind: 'reading-board' }
  /** No board to start from in a PDF selection: the user picks the position the text is read
   * from. `misread`: something like a board is there, but not a legal position. `move1`: none
   * is needed, the text starts with move 1. */
  | { kind: 'no-board'; misread: boolean; move1?: boolean }
  | {
      kind: 'review'
      position: EditorPosition
      /** The position as read from the image, for "Back to the board as read"; null when
       * there was none and the user sets it up by hand. */
      read: EditorPosition | null
      unsure: string[]
      sideKnown: boolean
      boardBox?: Box | null
    }
  | { kind: 'working'; step: JobStep | null }
  | { kind: 'error'; error: JobError; startFen?: string }

export type ImportEvent =
  | { type: 'readBoard' }
  | { type: 'boardRead'; read: BoardRead; sideHint?: 'w' | 'b'; side?: 'w' | 'b' }
  | { type: 'noBoard'; misread: boolean; move1?: boolean }
  | { type: 'setUp' }
  | { type: 'edit'; position: EditorPosition }
  | { type: 'readText' }
  | { type: 'step'; step: JobStep | null }
  | { type: 'failed'; error: JobError; startFen?: string }
  | { type: 'restore'; phase: ImportPhase }

export const START: ImportPhase = { kind: 'reading-board' }

export function importReducer(phase: ImportPhase, event: ImportEvent): ImportPhase {
  switch (event.type) {
    case 'readBoard':
      return START
    case 'boardRead': {
      const position = parseFen(event.read.fen)
      if (!position)
        return {
          kind: 'error',
          error: { code: 'BOARD_INVALID', message: 'The board could not be read.', detail: {} },
        }
      // The W/B marker printed beside a PDF diagram, when the server couldn't read it.
      // `side`: what a puzzle's page says about who moves, which wins over the board.
      const hint = event.side ?? (!event.read.sideKnown && event.sideHint)
      const read = hint ? { ...position, turn: hint } : position
      return {
        kind: 'review',
        position: read,
        read,
        unsure: event.read.lowConfidence,
        sideKnown: event.read.sideKnown || Boolean(hint),
        boardBox: event.read.boardBox,
      }
    }
    case 'noBoard':
      return { kind: 'no-board', misread: event.misread, move1: event.move1 }
    case 'setUp':
      return {
        kind: 'review',
        position: START_POSITION,
        read: null,
        unsure: [],
        sideKnown: false,
        boardBox: null,
      }
    case 'edit':
      return phase.kind === 'review' ? { ...phase, position: event.position } : phase
    case 'readText':
      return { kind: 'working', step: null }
    case 'step':
      return phase.kind === 'working' ? { kind: 'working', step: event.step } : phase
    case 'failed':
      return { kind: 'error', error: event.error, startFen: event.startFen }
    case 'restore':
      return event.phase
  }
}
