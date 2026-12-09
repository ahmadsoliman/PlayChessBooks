// SPDX-License-Identifier: GPL-3.0-or-later
// Lesson → PGN for "Copy PGN". Mirrors backend `lesson_to_pgn` (python-chess exporter
// layout), checked against it in pgn.test.ts.
import type { Lesson, MoveNode, TextBlock } from '../types/lesson'

const ROSTER: [string, string][] = [
  ['Event', '?'],
  ['Site', '?'],
  ['Date', '????.??.??'],
  ['Round', '?'],
  ['White', '?'],
  ['Black', '?'],
  ['Result', '*'],
]
const INITIAL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const blocksText = (blocks: TextBlock[]) =>
  blocks.map((b) => b.segments.map((s) => s.text).join('')).join('\n\n')

const comment = (text: string) => `{ ${text.replace(/}/g, ')')} }`

export function lessonToPgn(lesson: Lesson): string {
  const headers = lesson.headers
  const tags = ROSTER.map(([k, d]) => [k, headers[k] ?? d])
  for (const [k, v] of Object.entries(headers)) {
    if (!ROSTER.some(([r]) => r === k)) tags.push([k, v])
  }
  if (lesson.startFen !== INITIAL) tags.push(['FEN', lesson.startFen], ['SetUp', '1'])
  const head = tags.map(([k, v]) => `[${k} "${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`)

  const [, turn, , , , full] = lesson.startFen.split(' ')
  const offset = turn === 'b' ? 1 : 0
  const firstNumber = Number(full) || 1
  const label = (n: MoveNode, force: boolean) => {
    const idx = n.ply - 1 + offset
    const num = firstNumber + Math.floor(idx / 2)
    if (idx % 2 === 0) return `${num}. ${n.san}`
    return force ? `${num}... ${n.san}` : n.san
  }

  const out: string[] = []
  const intro = blocksText(lesson.intro)
  if (intro) out.push(comment(intro))

  /** Writes one move; returns whether the next move needs its number. */
  const emit = (n: MoveNode, force: boolean): boolean => {
    const pre = blocksText(n.preComment)
    if (pre) {
      out.push(comment(pre))
      force = true
    }
    out.push(label(n, force))
    for (const nag of n.nags) out.push(`$${nag}`)
    const c = blocksText(n.comment)
    if (c) out.push(comment(c))
    return !!c
  }

  const line = (from: MoveNode, force: boolean) => {
    let n = from
    while (n.children.length) {
      const [main, ...alts] = n.children
      force = emit(main, force)
      for (const alt of alts) {
        out.push('(')
        line(alt, emit(alt, true))
        out.push(')')
        force = true
      }
      n = main
    }
  }
  line(lesson.root, true)
  out.push(headers.Result ?? '*')
  return `${head.join('\n')}\n\n${wrap(out.join(' '), 80)}\n`
}

function wrap(text: string, width: number): string {
  const lines: string[] = []
  let cur = ''
  for (const word of text.split(' ')) {
    if (cur && cur.length + 1 + word.length > width) {
      lines.push(cur)
      cur = word
    } else cur = cur ? `${cur} ${word}` : word
  }
  if (cur) lines.push(cur)
  return lines.join('\n')
}
