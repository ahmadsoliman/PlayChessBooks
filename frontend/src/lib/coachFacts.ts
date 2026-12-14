// SPDX-License-Identifier: GPL-3.0-or-later
// The facts the coach gets from the lesson screen (docs/ai-coach.md, "Grounding"): the
// position before and after the move on the board, Stockfish's lines for each, and the
// author's text the user has already seen. Never a book move or text that is still hidden.
import {
  analyse,
  blocksToText,
  movesInQuestion,
  type CoachKind,
  type CoachLineMove,
  type CoachMove,
  type CoachPosition,
  type CoachRequest,
  type CoachTurn,
} from './coach'
import { moveNumberOf, playSan, turnOf } from './position'
import { node, parentOf } from './tree'
import { currentFen, useLesson, type LessonState } from '../store/lessonStore'

type State = Pick<
  LessonState,
  'lesson' | 'tree' | 'currentId' | 'temp' | 'mode' | 'introShown' | 'revealAll' | 'revealedMain'
>

/** How long Stockfish looks at each position, in milliseconds. */
export const ENGINE_MS = 800

/** "14. Nf3" or "14... Nf6", from the position the move is played in. */
export function moveText(fenBefore: string, san: string): string {
  const n = moveNumberOf(fenBefore)
  return turnOf(fenBefore) === 'white' ? `${n}. ${san}` : `${n}... ${san}`
}

/** The move on the board and the positions around it. */
export interface BoardMove {
  /** The position now. */
  fen: string
  /** The move that led here and the position before it; null at the start. */
  move: { san: string; uci: string; before: string } | null
}

export function boardMove(s: State): BoardMove {
  const fen = currentFen(s)
  if (!s.tree) return { fen, move: null }
  if (s.temp?.moves.length) {
    const moves = s.temp.moves
    const last = moves[moves.length - 1]
    const before =
      moves.length > 1 ? moves[moves.length - 2].fen : node(s.tree, s.temp.baseId).fenAfter
    return { fen, move: { san: last.san, uci: last.uci, before } }
  }
  const cur = node(s.tree, s.currentId)
  const parent = parentOf(s.tree, cur.id)
  if (!parent || !cur.uci) return { fen, move: null }
  return { fen, move: { san: cur.san, uci: cur.uci, before: parent.fenAfter } }
}

/**
 * The author's text the user has seen near the board's move, nearest first: the move's own
 * text, the text of the move before it, then the lesson's introduction once it was shown.
 */
export function seenBookText(s: State): string[] {
  if (!s.tree || !s.lesson) return []
  const out: string[] = []
  const at = s.temp ? node(s.tree, s.temp.baseId) : node(s.tree, s.currentId)
  out.push(blocksToText([...at.preComment, ...at.comment]))
  const parent = parentOf(s.tree, at.id)
  if (parent) out.push(blocksToText([...parent.preComment, ...parent.comment]))
  const introSeen = s.mode !== 'study' || s.revealAll || s.introShown || s.revealedMain > 0
  if (introSeen) out.push(blocksToText(s.lesson.intro))
  return out.filter(Boolean)
}

/** The current move's own text (for "Explain the author"). */
export function moveBookText(s: State): string {
  if (!s.tree) return ''
  const at = s.temp ? node(s.tree, s.temp.baseId) : node(s.tree, s.currentId)
  return blocksToText([...at.preComment, ...at.comment])
}

async function position(id: string, fen: string, label: string): Promise<CoachPosition> {
  return { id, fen, label, engine: await analyse(fen, ENGINE_MS) }
}

/** The positions before and after the board's move (or the one position at the start). */
async function around(
  b: BoardMove,
): Promise<{ positions: CoachPosition[]; focus: string; move?: CoachMove }> {
  if (!b.move)
    return {
      positions: [await position('position', b.fen, 'the position on the board')],
      focus: 'position',
    }
  const text = moveText(b.move.before, b.move.san)
  const [before, after] = [
    await position('before', b.move.before, `before ${text}`),
    await position('after', b.fen, `after ${text}`),
  ]
  return { positions: [before, after], focus: 'after', move: { from: 'before', uci: b.move.uci } }
}

/** "Why this move?", "Explain the author" and questions typed in the Ask box. */
export async function panelRequest(
  s: State,
  kind: Extract<CoachKind, 'why_move' | 'explain_text' | 'ask'>,
  question?: string,
  history?: CoachTurn[],
): Promise<CoachRequest> {
  const b = boardMove(s)
  const facts = await around(b)
  const req: CoachRequest = {
    kind,
    ...facts,
    bookText: kind === 'explain_text' ? [moveBookText(s)] : seenBookText(s),
  }
  if (kind === 'ask' && question) {
    req.question = question
    req.history = history
    // "What about ...g5?": play the moves the question names and look at them too.
    const named = movesInQuestion(b.fen, question).slice(0, 2)
    for (const [i, m] of named.entries()) {
      req.positions.push(
        await position(
          i ? `whatif${i + 1}` : 'whatif',
          m.fen,
          `after ${moveText(b.fen, m.san)} (asked about)`,
        ),
      )
    }
  }
  return req
}

/** Why the user's guess isn't in the book. The book's move is still hidden: it isn't sent. */
export async function missRequest(
  fen: string,
  playedSan: string,
  bookText: string[],
): Promise<CoachRequest> {
  const played = playSan(fen, playedSan)
  if (!played) throw new Error('The guess is not a legal move.')
  const text = moveText(fen, played.san)
  const positions = [
    await position('before', fen, 'the position where the user guessed'),
    await position('guess', played.fen, `after the user's guess ${text}`),
  ]
  return {
    kind: 'why_not_guess',
    positions,
    focus: 'guess',
    guess: { from: 'before', uci: played.uci },
    bookText,
  }
}

/** A coach hint: the idea of the book move, never the move itself (the server checks). */
export async function hintRequest(
  fen: string,
  bookUci: string,
  bookText: string[],
): Promise<CoachRequest> {
  return {
    kind: 'hint',
    positions: [await position('before', fen, 'the position to find a move in')],
    focus: 'before',
    bookMove: { from: 'before', uci: bookUci },
    bookText,
  }
}

/**
 * Show a line from an answer on the board, as moves tried off the book, when it starts from
 * the position on the board or the one before it. Returns false when it can't.
 */
export function showLine(
  fromFen: string | undefined,
  moves: CoachLineMove[],
  upTo: number,
): boolean {
  const s = useLesson.getState()
  if (!s.tree || !fromFen) return false
  const played = moves.slice(0, upTo + 1).map((m) => ({ san: m.san, uci: m.uci, fen: m.fenAfter }))
  if (currentFen(s) === fromFen) {
    if (s.temp) useLesson.setState({ temp: { ...s.temp, moves: [...s.temp.moves, ...played] } })
    else useLesson.setState({ temp: { baseId: s.currentId, moves: played }, guessFeedback: null })
    return true
  }
  const b = boardMove(s)
  if (b.move?.before !== fromFen) return false
  if (s.temp) {
    const moves = s.temp.moves.slice(0, -1)
    useLesson.setState({ temp: { ...s.temp, moves: [...moves, ...played] } })
    return true
  }
  const parent = s.tree.parent.get(s.currentId)
  if (!parent) return false
  s.goTo(parent.id)
  useLesson.setState({ temp: { baseId: parent.id, moves: played }, guessFeedback: null })
  return true
}
