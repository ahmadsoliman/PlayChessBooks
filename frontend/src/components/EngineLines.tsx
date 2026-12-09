// SPDX-License-Identifier: GPL-3.0-or-later
import { formatScore, pvToSan, type EngineLine } from '../lib/engine/uci'
import { useEngine } from '../store/engineStore'

const NO_LINES: EngineLine[] = []

/** Depth, evaluation and the top 2 lines in SAN (PRD §9). */
export function EngineLines({ fen }: { fen: string }) {
  const enabled = useEngine((s) => s.enabled)
  const lines = useEngine((s) => (s.fen === fen ? s.lines : NO_LINES))
  if (!enabled) return null
  return (
    <div
      className="border-b border-stone-200 bg-stone-50 px-4 py-2 text-sm"
      data-testid="engine-lines"
    >
      <div className="mb-1 flex justify-between text-xs text-stone-500">
        <span>Stockfish 19</span>
        <span>{lines[0] ? `depth ${lines[0].depth}` : 'thinking…'}</span>
      </div>
      {lines.slice(0, 2).map((l) => (
        <div key={l.multipv} className="truncate">
          <span className="mr-2 inline-block w-12 font-mono font-bold">{formatScore(l.score)}</span>
          <span className="text-stone-700">{pvToSan(fen, l.pv, 8)}</span>
        </div>
      ))}
    </div>
  )
}
