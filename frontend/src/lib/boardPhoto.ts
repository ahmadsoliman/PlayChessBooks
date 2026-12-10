// SPDX-License-Identifier: GPL-3.0-or-later
// Cropping the user's photo to the board the server found (PRD §22.3).
export type Box = [number, number, number, number]

/** The board box with a small margin, so the frame and coordinates stay in view. */
export function padBox([x0, y0, x1, y1]: Box, margin = 0.04): Box {
  const mx = (x1 - x0) * margin
  const my = (y1 - y0) * margin
  return [Math.max(0, x0 - mx), Math.max(0, y0 - my), Math.min(1, x1 + mx), Math.min(1, y1 + my)]
}
