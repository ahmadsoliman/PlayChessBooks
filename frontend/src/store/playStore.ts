// SPDX-License-Identifier: GPL-3.0-or-later
// Play vs computer (PRD §12): a training ground, no grading.
import { create } from 'zustand'
import { EngineWorker } from '../lib/engine/EngineWorker'
import { FULL_STRENGTH, LEVELS } from '../lib/engine/uci'
import { gameResult, type GameResult } from '../lib/game'
import { playUci, turnOf, type Color, type PlayedMove } from '../lib/position'

export interface Game {
  startFen: string
  userColor: Color
  level: number
  moves: PlayedMove[]
  /** Lesson node the game started from, to mark moves that still follow the book. */
  bookNodeId: string | null
  result: (GameResult & { resigned?: boolean }) | null
}

export interface PlayState {
  game: Game | null
  /** Settings for the next game. */
  setup: { startFen: string; bookNodeId: string | null; userColor: Color; level: number } | null
  thinking: boolean
  openSetup: (startFen: string, bookNodeId: string | null) => void
  updateSetup: (s: Partial<NonNullable<PlayState['setup']>>) => void
  start: () => void
  userMove: (uci: string) => void
  takeBack: () => void
  resign: () => void
  playAgain: () => void
  switchSides: () => void
  close: () => void
}

/** Minimum time before the computer's reply appears, so the user sees it happen. */
export const REPLY_DELAY_MS = 500

let opponent: EngineWorker | null = null
const getOpponent = () => (opponent ??= new EngineWorker())

export function gameFen(g: Game): string {
  return g.moves.length ? g.moves[g.moves.length - 1].fen : g.startFen
}

export const usePlay = create<PlayState>()((set, get) => {
  /** Ask the engine for a move if it is the computer's turn. */
  const maybeComputerMove = async () => {
    const g = get().game
    if (!g || g.result) return
    const fen = gameFen(g)
    if (turnOf(fen) === g.userColor) return
    set({ thinking: true })
    const level = LEVELS[g.level]
    const engine = getOpponent()
    await engine.setOptions(level.options)
    const [best] = await Promise.all([
      engine.search(fen, `movetime ${level.movetimeMs}`),
      new Promise((r) => setTimeout(r, REPLY_DELAY_MS)),
    ])
    const now = get().game
    // The user may have taken back, resigned or restarted while the engine was thinking.
    if (now !== g || !best) return set({ thinking: false })
    applyMove(best)
    set({ thinking: false })
  }

  const applyMove = (uci: string): boolean => {
    const g = get().game
    if (!g || g.result) return false
    const played = playUci(gameFen(g), uci)
    if (!played) return false
    const moves = [...g.moves, played]
    set({ game: { ...g, moves, result: gameResult(g.startFen, moves) } })
    return true
  }

  return {
    game: null,
    setup: null,
    thinking: false,

    openSetup: (startFen, bookNodeId) =>
      set((s) => ({
        game: null,
        setup: {
          startFen,
          bookNodeId,
          userColor: s.setup?.userColor ?? turnOf(startFen),
          level: s.setup?.level ?? FULL_STRENGTH,
        },
      })),

    updateSetup: (u) => set((s) => (s.setup ? { setup: { ...s.setup, ...u } } : {})),

    start: () => {
      const s = get().setup
      if (!s) return
      set({
        game: {
          startFen: s.startFen,
          userColor: s.userColor,
          level: s.level,
          moves: [],
          bookNodeId: s.bookNodeId,
          result: null,
        },
      })
      void maybeComputerMove()
    },

    userMove: (uci) => {
      const g = get().game
      if (!g || g.result || get().thinking) return
      if (turnOf(gameFen(g)) !== g.userColor) return
      if (applyMove(uci)) void maybeComputerMove()
    },

    takeBack: () => {
      const g = get().game
      if (!g || !g.moves.length) return
      opponent?.stop()
      // Undo back to the last position where it was the user's turn.
      const moves = [...g.moves]
      do moves.pop()
      while (moves.length && turnOf(moves[moves.length - 1].fen) !== g.userColor)
      const fen = moves.length ? moves[moves.length - 1].fen : g.startFen
      set({ game: { ...g, moves, result: null }, thinking: false })
      if (turnOf(fen) !== g.userColor) void maybeComputerMove()
    },

    resign: () => {
      const g = get().game
      if (!g || g.result) return
      opponent?.stop()
      const score = g.userColor === 'white' ? '0-1' : '1-0'
      set({
        game: { ...g, result: { score, reason: 'You resigned.', resigned: true } },
        thinking: false,
      })
    },

    playAgain: () => {
      get().start()
    },

    switchSides: () => {
      const s = get().setup
      if (!s) return
      set({ setup: { ...s, userColor: s.userColor === 'white' ? 'black' : 'white' } })
      get().start()
    },

    close: () => {
      opponent?.stop()
      set({ game: null, thinking: false })
    },
  }
})
