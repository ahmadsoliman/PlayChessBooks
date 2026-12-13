// SPDX-License-Identifier: GPL-3.0-or-later
import { useMemo } from 'react'
import { positionResult, type GameResult } from '../lib/game'
import { pathTo } from '../lib/tree'
import { useLesson } from '../store/lessonStore'
import { usePlay } from '../store/playStore'

/**
 * The result when the position on the board ends the game (checkmate, stalemate or a
 * draw by the rules), else null. Repetitions count every position of the line on the
 * board: the lesson's moves up to here plus any moves tried off the book, or the
 * Play vs computer game.
 */
export function useGameEnd(): GameResult | null {
  const mode = useLesson((s) => s.mode)
  const tree = useLesson((s) => s.tree)
  const currentId = useLesson((s) => s.currentId)
  const temp = useLesson((s) => s.temp)
  const game = usePlay((p) => p.game)
  const setupFen = usePlay((p) => p.setup?.startFen)
  const looking = usePlay((p) => p.viewPly !== null)
  return useMemo(() => {
    if (mode === 'play') {
      // Looking back at an earlier move of the game: that position hasn't ended anything.
      if (game && looking) return null
      if (game)
        return game.result ?? positionResult([game.startFen, ...game.moves.map((m) => m.fen)])
      if (setupFen) return positionResult([setupFen])
    }
    if (!tree) return null
    const base = temp?.baseId ?? currentId
    const fens = [tree.root.fenAfter, ...pathTo(tree, base).map((n) => n.fenAfter)]
    if (temp) fens.push(...temp.moves.map((m) => m.fen))
    return positionResult(fens)
  }, [mode, tree, currentId, temp, game, setupFen, looking])
}
