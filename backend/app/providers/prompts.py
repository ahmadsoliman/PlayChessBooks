# SPDX-License-Identifier: GPL-3.0-or-later

TRANSCRIBE_PAGE = """Transcribe the text in this image of a chess book page as markdown.

Rules:
- Keep paragraphs, separated by a blank line.
- Wrap bold text in **double asterisks**. In chess books the moves actually played are
  printed in bold; keep that bold exactly. Bold whole moves, piece letter included
  ("**1 Kg6 Kh8**", not "**1** K**g6**").
- Chess pieces are often printed as small figurine icons. Write them as English letters:
  king K, queen Q, rook R, bishop B, knight N. Write nothing for a pawn icon.
  Look closely at kings and bishops: the king icon is a crown with a small cross on top,
  the bishop icon is a tall pointed hat.
- Keep move numbers, "..." before Black's moves, and symbols like ! ? !! ?? !? ?! + # = ± ∓ +- -+.
- Keep parentheses and brackets exactly as printed.
- Keep game results at the end of a line of moves (1-0, 0-1, 1/2-1/2).
- Skip chess diagrams and pictures: do not describe them or add captions for them.
- Do not add, explain, summarize or correct anything. Output only the transcription."""

READ_MARKER = """This crop is the label printed next to a chess diagram. Transcribe it exactly,
one line per printed line. Output only the text."""
