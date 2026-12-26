// SPDX-License-Identifier: GPL-3.0-or-later
// PGN → lesson, for "Load a PGN" in the board editor (PRD §22.5). The other way is lib/pgn.ts.
// chess.js reads PGN too, but drops the variations, so this keeps them, with comments and
// symbols. Reading is lenient: a move that can't be played ends its line, the rest is kept.
import { validateFen } from 'chess.js'
import type { Lesson, MoveNode, TextBlock } from '../types/lesson'
import { buildFen, parseFen, problems } from './boardEdit'
import { moveNumberOf, turnOf } from './fen'
import { boardOnlyLesson } from './library'
import { INITIAL_FEN, playSan } from './position'

export interface LoadedPgn {
  lesson: Lesson
  /** The last move of the main line: the position the editor shows. */
  end: MoveNode
  /** Where the main line stopped early, e.g. `12... Nf9`. */
  stoppedAt: string | null
  /** Variations cut short by a move that can't be played. */
  cutVariations: number
  /** How many games the text has; only the first is loaded. */
  games: number
}

export type PgnResult = { ok: true; pgn: LoadedPgn } | { ok: false; error: string }

const SUFFIX: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 }
/** By code point from ♔ to ♟. */
const FIGURINES = ['K', 'Q', 'R', 'B', 'N', '']
const RESULT = /^(1-0|0-1|1\/2-1\/2|½-½|\*)$/

// A tag, a {comment}, a ;comment, a bracket, a $symbol, or a word.
const TOKEN =
  /\[\s*(\w+)\s+"((?:\\.|[^"\\])*)"\s*\]|\{([^}]*)(?:\}|$)|;([^\n]*)|([()])|\$(\d+)|([^\s(){};$]+)/g

/** The line being read. */
interface Line {
  /** The last move read. */
  at: MoveNode
  /** The move before it: where a variation on `at` starts. */
  before: MoveNode | null
  /** A move in the line could not be played, so the rest of it is skipped. */
  dead: boolean
}

export function readPgn(text: string): PgnResult {
  // Lines starting with % are notes for other programs.
  const source = text.replace(/^\uFEFF/, '').replace(/^%.*$/gm, '')
  const tokens = [...source.matchAll(TOKEN)]
  const isMove = (t: RegExpMatchArray) => t[1] === undefined
  const firstMove = tokens.findIndex(isMove)
  if (firstMove < 0) return { ok: false, error: NO_MOVES }
  const headers = Object.fromEntries(
    tokens.slice(0, firstMove).map((t) => [t[1], t[2].replace(/\\(.)/g, '$1')]),
  )
  const startFen = headers.FEN ? startOf(headers.FEN) : INITIAL_FEN
  if (!startFen)
    return { ok: false, error: 'The starting position (FEN) in this PGN is not legal.' }

  const lesson = boardOnlyLesson(startFen, titleOf(headers))
  lesson.headers = Object.fromEntries(
    Object.entries(headers).filter(([k, v]) => k !== 'FEN' && k !== 'SetUp' && isFilled(v)),
  )
  let nextId = 1
  let stoppedAt: string | null = null
  let cutVariations = 0
  let line: Line = { at: lesson.root, before: null, dead: false }
  /** The lines the current variation is inside. */
  const outer: Line[] = []
  /** Comments before a variation's first move. */
  let pre: TextBlock[] = []

  const playWord = (word: string) => {
    const move = word.replace(/^\d*[.…]+/, '') // "12.e4", "12...e5", "12."
    if (!move || /^\d+$/.test(move) || /^e\.?p\.?$/i.test(move)) return
    const glyph = move.match(/[!?]+$/)?.[0] ?? ''
    const nag = SUFFIX[glyph]
    const san = move
      .slice(0, move.length - glyph.length)
      .replace(/[♔-♟]/g, (c) => FIGURINES[(c.charCodeAt(0) - 0x2654) % 6])
      .replace(/^0-0-0/, 'O-O-O')
      .replace(/^0-0/, 'O-O')
    const from = line.at
    // A symbol on its own, as in "e4 !?".
    if (!san) return nag && from !== line.before ? addNag(from, nag) : undefined
    // Signs some books write in the moves: "+-", "=", "N" (a new move).
    if (san === 'N' || (!/[a-z]/i.test(san) && san !== '--')) return
    // chess.js can pass a turn ("--"); a lesson has no such move.
    const played = san === '--' ? null : playSan(from.fenAfter, san)
    if (!played) {
      line.dead = true
      if (outer.length) cutVariations++
      else {
        const dots = turnOf(from.fenAfter) === 'white' ? '.' : '...'
        stoppedAt = `${moveNumberOf(from.fenAfter)}${dots} ${move}`
      }
      return
    }
    // The same move again, in another variation, continues the line already there.
    let n = from.children.find((c) => c.uci === played.uci)
    if (!n) {
      n = {
        id: `n${nextId++}`,
        ply: from.ply + 1,
        san: played.san,
        uci: played.uci,
        fenAfter: played.fen,
        nags: [],
        preComment: pre,
        comment: [],
        annotations: [],
        children: [],
        isMainLine: !outer.length,
      }
      from.children.push(n)
    }
    pre = []
    if (nag) addNag(n, nag)
    line = { at: n, before: from, dead: false }
  }

  for (const [, tag, , brace, semi, paren, nag, word] of tokens.slice(firstMove)) {
    if (tag !== undefined) break // the next game
    if (word !== undefined && RESULT.test(word)) {
      if (outer.length) continue
      lesson.headers.Result = word === '½-½' ? '1/2-1/2' : word
      break
    }
    if (paren === '(') {
      // A variation replaces the last move, so it starts from the position before it.
      outer.push(line)
      const { at, before, dead } = line
      line = { at: before ?? at, before, dead: dead || !before }
      pre = []
    } else if (paren === ')') {
      line = outer.pop() ?? line
      pre = []
    } else if (line.dead) {
      continue
    } else if (word !== undefined) {
      playWord(word)
    } else if (nag !== undefined) {
      if (line.at !== line.before && line.at !== lesson.root) addNag(line.at, Number(nag))
    } else {
      const c = commentText(brace ?? semi)
      if (!c) continue
      if (line.at === line.before) pre.push(block(c))
      else if (line.at === lesson.root) lesson.intro.push(block(c))
      else line.at.comment.push(block(c))
    }
  }

  if (!lesson.root.children.length) {
    return {
      ok: false,
      error: stoppedAt
        ? `The first move, ${stoppedAt}, can't be played from the starting position.`
        : NO_MOVES,
    }
  }
  return {
    ok: true,
    pgn: { ...loadedPgn(lesson), stoppedAt, cutVariations, games: countGames(source) },
  }
}

const NO_MOVES = 'No moves found in this PGN.'

/** A lesson made here before, back in the editor. */
export function loadedPgn(lesson: Lesson): LoadedPgn {
  let end = lesson.root
  while (end.children[0]) end = end.children[0]
  return { lesson, end, stoppedAt: null, cutVariations: 0, games: 1 }
}

/** "12. Nf3" or "12... Nf6": the game's last move. */
export function endLabel({ end }: LoadedPgn): string {
  const black = turnOf(end.fenAfter) === 'white' // Black moved last
  return `${moveNumberOf(end.fenAfter) - (black ? 1 : 0)}${black ? '...' : '.'} ${end.san}`
}

/** The loaded game when the editor still shows its last position (`fen`, as the editor writes
 * it), else null: after an edit the moves no longer lead to the board. */
export function pgnAt(pgn: LoadedPgn | null, fen: string): LoadedPgn | null {
  const end = pgn && parseFen(pgn.end.fenAfter)
  return end && buildFen(end) === fen ? pgn : null
}

/** The FEN tag's position, or null when it is not legal. */
function startOf(fen: string): string | null {
  const position = parseFen(fen)
  if (!position || problems(position).length) return null
  const [, , , ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/)
  const base = buildFen(position).split(' ').slice(0, 3).join(' ')
  // The en passant square and the move counters come along when they make sense.
  const exact = `${base} ${ep} ${half} ${full}`
  return validateFen(exact).ok ? exact : `${base} - 0 1`
}

function addNag(n: MoveNode, nag: number) {
  if (nag && !n.nags.includes(nag)) n.nags.push(nag)
}

/** A comment without the clock, eval and arrow commands sites add (`[%clk 0:05:00]`). */
const commentText = (raw: string) =>
  raw
    .replace(/\[%[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const block = (text: string): TextBlock => ({ segments: [{ kind: 'text', text }] })

/** Each game starts with a block of tag lines. */
function countGames(text: string): number {
  let games = 0
  let inTags = false
  for (const l of text.replace(/\{[^}]*\}/g, '').split('\n')) {
    if (!l.trim()) continue
    const tag = /^\s*\[\s*\w+\s+"/.test(l)
    if (tag && !inTags) games++
    inTags = tag
  }
  return Math.max(1, games)
}

/** Not "?" or "????.??.??", which PGN writes for unknown. */
const isFilled = (v: string) => /[^?.\s]/.test(v)

function titleOf({ White = '', Black = '', Event = '' }: Record<string, string>): string {
  if (isFilled(White) && isFilled(Black)) return `${White} – ${Black}`
  return isFilled(Event) ? Event : 'Your game'
}
