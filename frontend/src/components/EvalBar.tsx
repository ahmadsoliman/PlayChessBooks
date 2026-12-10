// SPDX-License-Identifier: GPL-3.0-or-later
import { formatScore, whiteShare } from '../lib/engine/uci'
import type { Color } from '../lib/position'
import { useEngine } from '../store/engineStore'

/** Vertical evaluation bar beside the board; flips with the board (PRD §9). */
export function EvalBar({ orientation, fen }: { orientation: Color; fen: string }) {
  const enabled = useEngine((s) => s.enabled)
  const line = useEngine((s) => (s.fen === fen ? s.lines[0] : undefined))
  if (!enabled) return null
  const share = line ? whiteShare(line.score) : 0.5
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
      aria-valuetext={line ? formatScore(line.score) : 'Thinking'}
      data-testid="eval-bar"
    >
      <div
        className="bg-[#f1f3f8] transition-[height] duration-700 ease-[var(--ease-snap)]"
        style={{ height: whitePct }}
      />
      {line && (
        <span
          className={`absolute left-0 w-full text-center text-[9px] font-bold ${
            share >= 0.5 ? 'text-[#1b2236]' : 'text-[#f1f3f8]'
          } ${share >= 0.5 === (orientation === 'white') ? 'bottom-1' : 'top-1'}`}
        >
          {formatScore(line.score).replace('+', '')}
        </span>
      )}
    </div>
  )
}
