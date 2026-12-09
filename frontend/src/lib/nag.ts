// SPDX-License-Identifier: GPL-3.0-or-later
// Standard PGN NAGs (PRD §8). Colors are paired with the glyph so color is never the only signal.

export interface NagInfo {
  glyph: string
  label: string
  /** Tailwind text color class */
  text: string
  /** Hex color for board markers */
  color: string
}

export const NAGS: Record<number, NagInfo> = {
  1: { glyph: '!', label: 'Good move', text: 'text-green-700', color: '#15803d' },
  2: { glyph: '?', label: 'Mistake', text: 'text-orange-600', color: '#ea580c' },
  3: { glyph: '!!', label: 'Brilliant', text: 'text-teal-600', color: '#0d9488' },
  4: { glyph: '??', label: 'Blunder', text: 'text-red-700', color: '#b91c1c' },
  5: { glyph: '!?', label: 'Interesting', text: 'text-lime-700', color: '#4d7c0f' },
  6: { glyph: '?!', label: 'Dubious (inaccuracy)', text: 'text-yellow-700', color: '#a16207' },
  10: { glyph: '=', label: 'Equal', text: 'text-stone-600', color: '#57534e' },
  13: { glyph: '∞', label: 'Unclear', text: 'text-stone-600', color: '#57534e' },
  14: { glyph: '⩲', label: 'White is slightly better', text: 'text-stone-600', color: '#57534e' },
  15: { glyph: '⩱', label: 'Black is slightly better', text: 'text-stone-600', color: '#57534e' },
  16: { glyph: '±', label: 'White is better', text: 'text-stone-600', color: '#57534e' },
  17: { glyph: '∓', label: 'Black is better', text: 'text-stone-600', color: '#57534e' },
  18: { glyph: '+−', label: 'White is winning', text: 'text-stone-600', color: '#57534e' },
  19: { glyph: '−+', label: 'Black is winning', text: 'text-stone-600', color: '#57534e' },
}

/** The move-quality NAG (1-6) of a node, if any. */
export function moveNag(nags: number[]): NagInfo | null {
  const n = nags.find((g) => g >= 1 && g <= 6)
  return n ? NAGS[n] : null
}

export function evalNags(nags: number[]): NagInfo[] {
  return nags.filter((g) => g >= 10 && NAGS[g]).map((g) => NAGS[g])
}
