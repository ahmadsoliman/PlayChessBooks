// SPDX-License-Identifier: GPL-3.0-or-later
// Extra chessground brushes, added next to its defaults, and the shapes for the author's
// ideas (PRD §11.2). Engine arrows are solid green; the author's ideas use other colours
// and are thinner, so the two are never confused.
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import type { MoveNode } from '../types/lesson'

export const BRUSHES = {
  engine1: { key: 'engine1', color: '#15803d', opacity: 0.75, lineWidth: 13 },
  engine2: { key: 'engine2', color: '#15803d', opacity: 0.4, lineWidth: 8 },
  ref: { key: 'ref', color: '#2563eb', opacity: 0.8, lineWidth: 10 },
  refSquare: { key: 'refSquare', color: '#2563eb', opacity: 0.6, lineWidth: 6 },
  threat: { key: 'threat', color: '#ea580c', opacity: 0.7, lineWidth: 8 },
  idea: { key: 'idea', color: '#7c3aed', opacity: 0.6, lineWidth: 8 },
  prevented: { key: 'prevented', color: '#57534e', opacity: 0.55, lineWidth: 8 },
  target: { key: 'target', color: '#ca8a04', opacity: 0.8, lineWidth: 6 },
  good: { key: 'good', color: '#0d9488', opacity: 0.75, lineWidth: 9 },
  bad: { key: 'bad', color: '#dc2626', opacity: 0.7, lineWidth: 8 },
  // Guess the move hint: rings the piece to move, in a bright green (lighter than the engine).
  hint: { key: 'hint', color: '#22c55e', opacity: 0.9, lineWidth: 7 },
}

/** A "no entry" sign drawn on the destination of a prevented move. */
const NO_ENTRY =
  '<g opacity="0.85"><circle cx="50" cy="50" r="22" fill="white" stroke="#57534e" stroke-width="7"/>' +
  '<line x1="35" y1="65" x2="65" y2="35" stroke="#57534e" stroke-width="7"/></g>'

export function annotationShapes(annotations: MoveNode['annotations']): DrawShape[] {
  const out: DrawShape[] = []
  for (const a of annotations) {
    if (a.kind === 'arrow') {
      out.push({ orig: a.from as Key, dest: a.to as Key, brush: a.style })
      if (a.style === 'prevented') out.push({ orig: a.to as Key, customSvg: { html: NO_ENTRY } })
    } else {
      out.push({ orig: a.square as Key, brush: a.style })
    }
  }
  return out
}
