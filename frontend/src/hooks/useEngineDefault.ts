// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect } from 'react'
import { useEngine } from '../store/engineStore'
import type { Mode } from '../store/lessonStore'

/**
 * The engine is on when Explore (and the Analysis page, which is Explore) opens. Leaving
 * Explore puts it back as it was, so it never gives the answer away in Study or Play. The user
 * can still turn it off in Explore, or on elsewhere.
 */
export function useEngineDefault(mode: Mode) {
  useEffect(() => {
    if (mode !== 'explore') return
    const engine = useEngine.getState()
    const before = engine.enabled
    engine.setEnabled(true)
    return () => useEngine.getState().setEnabled(before)
  }, [mode])
}
