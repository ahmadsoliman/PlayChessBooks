// SPDX-License-Identifier: GPL-3.0-or-later
// Reading a FEN's fields, without the rules engine (lib/position.ts has the rest).
export type Color = 'white' | 'black'

/** Side to move in a FEN. */
export function turnOf(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white'
}

export function moveNumberOf(fen: string): number {
  return Number(fen.split(' ')[5] ?? 1)
}
