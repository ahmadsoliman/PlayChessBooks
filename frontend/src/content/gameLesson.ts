// SPDX-License-Identifier: GPL-3.0-or-later
// A famous game (src/content/games.ts) as a lesson the app can open without an account, at
// /games/<slug>/play. Its notes are ours, so they can be shown to everyone.
import { Chess } from 'chess.js'
import type { Lesson, MoveNode, TextBlock } from '../types/lesson'
import { gameBySlug, type FamousGame } from './games'

export const GAME_LESSON_PREFIX = 'game-'
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const text = (t: string): TextBlock => ({ segments: [{ kind: 'text', text: t }] })

/** The position after each ply of the game's main line (index 0 = the start). */
export function gameFens(game: FamousGame): string[] {
  const chess = new Chess()
  const fens = [chess.fen()]
  for (const san of game.moves.split(' ')) {
    chess.move(san)
    fens.push(chess.fen())
  }
  return fens
}

export function gameLesson(game: FamousGame): Lesson {
  const chess = new Chess()
  const root: MoveNode = {
    id: 'n0',
    ply: 0,
    san: '',
    uci: '',
    fenAfter: START_FEN,
    nags: [],
    preComment: [],
    comment: [],
    annotations: [],
    children: [],
    isMainLine: true,
  }
  let parent = root
  game.moves.split(' ').forEach((san, i) => {
    const m = chess.move(san)
    const ply = i + 1
    const node: MoveNode = {
      id: `n${ply}`,
      ply,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      fenAfter: chess.fen(),
      nags: [],
      preComment: [],
      comment: game.notes[ply] ? [text(game.notes[ply])] : [],
      annotations: [],
      children: [],
      isMainLine: true,
    }
    parent.children.push(node)
    parent = node
  })
  return {
    schemaVersion: 1,
    id: `${GAME_LESSON_PREFIX}${game.slug}`,
    groupId: null,
    title: game.name,
    createdAt: '2026-12-14T00:00:00Z',
    source: { diagramLabel: null, bookStyle: 'figurine-wb', book: null },
    headers: {
      White: game.white,
      Black: game.black,
      Event: game.event,
      Date: `${game.year}.??.??`,
      Result: game.result,
    },
    startFen: START_FEN,
    intro: [text(game.summary)],
    root,
    readingNotes: [],
  }
}

/** The lesson for `game-<slug>`, or null. */
export function gameLessonById(id: string): Lesson | null {
  if (!id.startsWith(GAME_LESSON_PREFIX)) return null
  const game = gameBySlug(id.slice(GAME_LESSON_PREFIX.length))
  return game && gameLesson(game)
}
