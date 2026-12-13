// SPDX-License-Identifier: GPL-3.0-or-later
import { formatScore, pvMoves, type EngineLine } from '../lib/engine/uci'
import { previewProps } from '../lib/movePreview'
import { displayScore, resultTitle, type GameResult } from '../lib/game'
import { useEngine } from '../store/engineStore'

const NO_LINES: EngineLine[] = []

/** Depth, evaluation and the top 2 lines in SAN (PRD §9); the result once the game is over. */
export function EngineLines({ fen, result = null }: { fen: string; result?: GameResult | null }) {
  const enabled = useEngine((s) => s.enabled)
  const lines = useEngine((s) => (s.fen === fen ? s.lines : NO_LINES))
  if (!enabled) return null
  return (
    <div
      className="border-b border-line-soft bg-sunken px-4 py-2 text-sm"
      data-testid="engine-lines"
    >
      <div className="mb-1 flex justify-between text-xs text-ink-faint">
        <span>Stockfish 19</span>
        <span>{result ? 'game over' : lines[0] ? `depth ${lines[0].depth}` : 'thinking…'}</span>
      </div>
      {result && (
        <div className="truncate" data-testid="engine-result">
          <span className="mr-2 inline-block w-12 font-mono font-bold">{displayScore(result)}</span>
          <span className="text-ink-soft">{resultTitle(result)}</span>
        </div>
      )}
      {!result &&
        lines.slice(0, 2).map((l) => (
          <div key={l.multipv} className="truncate">
            <span className="mr-2 inline-block w-12 font-mono font-bold">
              {formatScore(l.score)}
            </span>
            <span className="text-ink-soft" data-testid="engine-pv">
              {pvMoves(fen, l.pv, 8).map((m, i) => (
                <span key={i} className="rounded hover:bg-hover" {...previewProps(m.fen, m.uci)}>
                  {i ? ' ' : ''}
                  {m.text}
                </span>
              ))}
            </span>
          </div>
        ))}
    </div>
  )
}
