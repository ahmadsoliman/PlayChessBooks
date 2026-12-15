// SPDX-License-Identifier: GPL-3.0-or-later
import { create } from 'zustand'
import type { EngineLine } from '../lib/engine/uci'

export interface EngineState {
  enabled: boolean
  fen: string
  /** Best lines for `fen`, index 0 = best. */
  lines: EngineLine[]
  toggle: () => void
  setEnabled: (on: boolean) => void
  setLines: (fen: string, lines: EngineLine[]) => void
}

export const useEngine = create<EngineState>()((set) => ({
  enabled: false,
  fen: '',
  lines: [],
  toggle: () => set((s) => ({ enabled: !s.enabled, lines: [], fen: '' })),
  setEnabled: (on) => set((s) => (s.enabled === on ? s : { enabled: on, lines: [], fen: '' })),
  setLines: (fen, lines) => set({ fen, lines }),
}))
