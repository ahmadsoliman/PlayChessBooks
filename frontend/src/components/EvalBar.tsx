// SPDX-License-Identifier: GPL-3.0-or-later
import { formatScore, whiteShare } from '../lib/engine/uci'
import { winnerOf, type GameResult } from '../lib/game'
import type { Color } from '../lib/position'
import { useEngine } from '../store/engineStore'

/**
 * Vertical evaluation bar beside the board; flips with the board (PRD §9). When the game
 * is over it fills to the winner (or sits at the middle for a draw) and shows the score.
 */
export function EvalBar({
  orientation,
  fen,
  result = null,
}: {
  orientation: Color
  fen: string
  result?: GameResult | null
}) {
  const enabled = useEngine((s) => s.enabled)
  const line = useEngine((s) => (s.fen === fen ? s.lines[0] : undefined))
  if (!enabled) return null
  const winner = result && winnerOf(result)
  const share = result
    ? winner === 'white'
      ? 1
      : winner === 'black'
        ? 0
        : 0.5
    : line
      ? whiteShare(line.score)
      : 0.5
  const label = result
    ? winner
      ? result.score
      : '½'
    : line
      ? formatScore(line.score).replace('+', '')
      : null
  const whitePct = `${(share * 100).toFixed(1)}%`
  return (
    <div
      className={`relative mr-1.5 flex w-4 shrink-0 overflow-hidden rounded-full bg-[#1b2236] shadow-[inset_0_0_0_1px_var(--line)] lg:w-5 ${
        orientation === 'white' ? 'flex-col-reverse' : 'flex-col'
      }`}
      role="meter"
      aria-label="Engine evaluation"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      aria-valuetext={result ? result.reason : line ? formatScore(line.score) : 'Thinking'}
      data-testid="eval-bar"
    >
      <div
        className="bg-[#f1f3f8] transition-[height] duration-700 ease-[var(--ease-snap)]"
        style={{ height: whitePct }}
      />
      {label && (
        <span
          className={`absolute left-0 w-full text-center font-bold ${label.length > 2 ? 'text-[8px] tracking-tighter' : 'text-[9px]'} ${
            result && !winner
              ? 'bg-[#5b6780] py-0.5 text-white'
              : share >= 0.5
                ? 'text-[#1b2236]'
                : 'text-[#f1f3f8]'
          } ${result && !winner ? 'top-1/2 -translate-y-1/2' : share >= 0.5 === (orientation === 'white') ? 'bottom-1' : 'top-1'}`}
        >
          {label}
        </span>
      )}
    </div>
  )
}
