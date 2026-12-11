// SPDX-License-Identifier: GPL-3.0-or-later
import { displayScore, resultDetail, resultTitle, type GameResult } from '../lib/game'

/** "Checkmate · 1–0": shown above the side panel when the position on the board ends the game. */
export function GameEndNotice({ result, fen }: { result: GameResult; fen: string }) {
  const decisive = result.score !== '1/2-1/2'
  return (
    <div
      role="status"
      className="mx-3 mt-2 flex items-center gap-3 rounded-xl border border-line bg-sunken px-3 py-2"
      data-testid="game-end"
    >
      <span
        className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-sm font-bold ${
          decisive ? 'bg-primary text-on-primary' : 'border border-line-strong text-ink'
        }`}
      >
        {displayScore(result)}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-book text-base font-semibold">{resultTitle(result)}</p>
        <p className="text-ink-soft">{resultDetail(result, fen)}</p>
      </div>
    </div>
  )
}
