// SPDX-License-Identifier: GPL-3.0-or-later
// Parsing of Stockfish's UCI output.
import { Chess } from 'chess.js'

export type Score = { cp: number } | { mate: number }

export interface EngineLine {
  multipv: number
  depth: number
  /** From White's point of view. */
  score: Score
  /** Moves in UCI notation. */
  pv: string[]
}

/**
 * Parse an `info` line. Returns null for lines without a score and PV (e.g. `info string`).
 * Stockfish reports scores for the side to move; `whiteToMove` converts them to White's view.
 */
export function parseInfo(line: string, whiteToMove: boolean): EngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const t = line.split(' ')
  const get = (key: string) => {
    const i = t.indexOf(key)
    return i >= 0 ? t[i + 1] : undefined
  }
  const depth = Number(get('depth'))
  const multipv = Number(get('multipv') ?? 1)
  const si = t.indexOf('score')
  if (si < 0 || Number.isNaN(depth)) return null
  const kind = t[si + 1]
  const raw = Number(t[si + 2])
  const sign = whiteToMove ? 1 : -1
  const score: Score = kind === 'mate' ? { mate: raw * sign } : { cp: raw * sign }
  const pv = t.slice(t.indexOf('pv') + 1)
  return { multipv, depth, score, pv }
}

export function parseBestMove(line: string): string | null {
  const m = line.match(/^bestmove (\S+)/)
  return m && m[1] !== '(none)' ? m[1] : null
}

/** "+1.25", "-0.40", "#3", "#-2" */
export function formatScore(s: Score): string {
  if ('mate' in s) return `#${s.mate}`
  const v = s.cp / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`
}

/** White's share of the eval bar, 0..1, with a logistic curve like most chess sites. */
export function whiteShare(s: Score): number {
  if ('mate' in s) return s.mate > 0 ? 1 : 0
  return 1 / (1 + Math.exp(-0.00368208 * s.cp))
}

/** Opponent strength levels for Play vs computer. */
export interface Level {
  label: string
  options: Record<string, string | number | boolean>
  movetimeMs: number
}

export const LEVELS: Level[] = [
  { label: 'Beginner', options: { UCI_LimitStrength: false, 'Skill Level': 0 }, movetimeMs: 100 },
  { label: 'Casual', options: { UCI_LimitStrength: false, 'Skill Level': 5 }, movetimeMs: 200 },
  { label: 'Club 1400', options: { UCI_LimitStrength: true, UCI_Elo: 1400 }, movetimeMs: 400 },
  { label: 'Club 1700', options: { UCI_LimitStrength: true, UCI_Elo: 1700 }, movetimeMs: 500 },
  { label: 'Expert 2000', options: { UCI_LimitStrength: true, UCI_Elo: 2000 }, movetimeMs: 700 },
  { label: 'Master 2400', options: { UCI_LimitStrength: true, UCI_Elo: 2400 }, movetimeMs: 900 },
  {
    label: 'Full strength',
    options: { UCI_LimitStrength: false, 'Skill Level': 20 },
    movetimeMs: 1500,
  },
]

export const FULL_STRENGTH = LEVELS.length - 1

/** A principal variation in SAN with move numbers, e.g. "1... Ke8 2. Kg6 Kf8". */
export function pvToSan(fen: string, pv: string[], max: number): string {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, max)) {
    try {
      const white = chess.turn() === 'w'
      const num = chess.moveNumber()
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      out.push(white ? `${num}. ${m.san}` : out.length ? m.san : `${num}... ${m.san}`)
    } catch {
      break
    }
  }
  return out.join(' ')
}
