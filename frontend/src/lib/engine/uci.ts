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

/**
 * Opponent strength levels for Play vs computer. Skill level alone (or `UCI_Elo`) with a
 * time limit barely changed how well Stockfish played, so each level also limits the search
 * depth, as Lichess does. Measured with scripts/engine-strength.mjs (PRD §25.4): the average
 * loss per move falls from about 87 centipawns (Beginner) to 10 (Full strength).
 */
export interface Level {
  label: string
  /**
   * A rough human Elo estimate, shown next to the label. Not measured against people: it
   * comes from the average loss per move (PRD §25.4) and Lichess's ratings for its own
   * skill-plus-depth levels, which these settings follow.
   */
  elo: string
  options: Record<string, string | number | boolean>
  /** Arguments of the UCI `go` command. */
  go: string
}

const skill = (n: number) => ({ UCI_LimitStrength: false, 'Skill Level': n })

export const LEVELS: Level[] = [
  { label: 'Beginner', elo: '800', options: skill(0), go: 'depth 1' },
  { label: 'Casual', elo: '1100', options: skill(3), go: 'depth 3' },
  { label: 'Club', elo: '1400', options: skill(6), go: 'depth 5' },
  { label: 'Strong club', elo: '1700', options: skill(10), go: 'depth 8' },
  { label: 'Expert', elo: '2000', options: skill(14), go: 'depth 10' },
  { label: 'Master', elo: '2300', options: skill(18), go: 'depth 14 movetime 900' },
  { label: 'Full strength', elo: '2800+', options: skill(20), go: 'movetime 1500' },
]

/** A level's name with its estimated Elo, e.g. "Club (1400)". */
export const levelName = (l: Level) => `${l.label} (${l.elo})`

export const FULL_STRENGTH = LEVELS.length - 1

/** A principal variation in SAN with move numbers, e.g. "1... Ke8 2. Kg6 Kf8". */
/** A line's moves one by one: the text to show, the move and the position after it. */
export function pvMoves(
  fen: string,
  pv: string[],
  max: number,
): { text: string; uci: string; fen: string }[] {
  const chess = new Chess(fen)
  const out: { text: string; uci: string; fen: string }[] = []
  for (const uci of pv.slice(0, max)) {
    try {
      const white = chess.turn() === 'w'
      const num = chess.moveNumber()
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      const text = white ? `${num}. ${m.san}` : out.length ? m.san : `${num}... ${m.san}`
      out.push({ text, uci: m.lan, fen: chess.fen() })
    } catch {
      break
    }
  }
  return out
}

export function pvToSan(fen: string, pv: string[], max: number): string {
  return pvMoves(fen, pv, max)
    .map((m) => m.text)
    .join(' ')
}
