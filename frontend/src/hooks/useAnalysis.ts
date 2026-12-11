// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { EngineWorker } from '../lib/engine/EngineWorker'
import type { EngineLine } from '../lib/engine/uci'
import { useEngine } from '../store/engineStore'

let analysis: EngineWorker | null = null
let configured: Promise<void> | null = null

/** The analysis engine: full strength, two lines. Created on first use. */
function getAnalysis(): { engine: EngineWorker; ready: Promise<void> } {
  if (!analysis) {
    analysis = new EngineWorker()
    configured = analysis.setOptions({ MultiPV: 2, UCI_LimitStrength: false, 'Skill Level': 20 })
  }
  return { engine: analysis, ready: configured! }
}

/**
 * Analyse `fen` whenever the engine is on (PRD §9, Engine). A finished game (`over`) is not
 * searched: Stockfish has no move to give there, and the result is shown instead.
 */
export function useAnalysis(fen: string, over = false) {
  const enabled = useEngine((s) => s.enabled)
  useEffect(() => {
    if (!enabled || !fen || over) {
      analysis?.stop()
      return
    }
    const { engine, ready } = getAnalysis()
    let cancelled = false
    const lines: EngineLine[] = []
    useEngine.getState().setLines(fen, [])
    ready.then(() => {
      if (cancelled) return
      engine.search(fen, 'depth 24', (line) => {
        if (cancelled) return
        lines[line.multipv - 1] = line
        useEngine.getState().setLines(fen, [...lines].filter(Boolean))
      })
    })
    return () => {
      cancelled = true
    }
  }, [fen, enabled, over])
}
