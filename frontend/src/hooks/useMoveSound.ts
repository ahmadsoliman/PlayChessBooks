// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef } from 'react'
import { moveSoundKind, playMoveSound } from '../lib/sound'

/** Play a move sound when the position on the board changes by a move. */
export function useMoveSound(fen: string, lastMove: string | undefined) {
  const prev = useRef<string | null>(null)
  useEffect(() => {
    const before = prev.current
    prev.current = fen
    if (before === null || before === fen || !lastMove) return
    playMoveSound(moveSoundKind(before, fen))
  }, [fen, lastMove])
}
