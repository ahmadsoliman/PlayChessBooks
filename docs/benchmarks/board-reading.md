# Board reading benchmark

Model: the chessimg2pos v2 board model (`board.onnx` from
[chessimg2pos v0.2.0](https://github.com/mdicio/chessimg2pos/releases/tag/v0.2.0), MIT), CPU,
onnxruntime. It reads the board crop from our own board finder (`pipeline/layout.py`); the
release's locator model isn't used.

It replaced ChessQ Nano on 2026-12-14 because ChessQ's license (PolyForm Noncommercial) doesn't
allow a paid product.

## Real book diagrams

`fixtures-private/diagrams/` (not in the public repo because of copyright):
- 6 diagrams from endgame books, checked by hand: open endgames, a crowded middlegame and the
  sample page.
- 27 diagrams from *Attack with Mikhail Tal* (`tal-page-NN-i.png`, a cream page with a different
  typeface). ChessQ, chessimg2pos and tsoj/Chess_diagram_to_FEN all read the same position on
  each one, and `test_board_is_found_and_squares_line_up` agrees on every light square. They
  were not checked square by square by hand.

The 8 full book pages in `fixtures-private/pages/` are also read by `test_real_pages.py`.

Measured 2026-12-14 with `scripts/bench_board.py` (exact boards out of 33):

| Images | chessimg2pos | ChessQ Nano (before) |
|---|---|---|
| Clean | 33 | 33 |
| Low resolution (96 px board) | 33 | not measured on this set |
| Simulated phone photo | 32 | not measured on this set |
| Blur, JPEG q20, crop off by 3%, turned 2°, uneven light | 33 each | not measured on this set |
| Synthetic (`--synthetic 50`) | 1 of 50 (96.5% of squares) | 1 of 50 (93.3% of squares) |

Time per board, including the board finder: about 0.06 s on a 4-core machine.

### Comparison with other readers (2026-12-14)

On 42 crops (the 15 hand-checked diagrams and page diagrams, plus the 27 Tal diagrams), each
spoiled the same way for every reader. Exact boards out of 42:

| Reader | License | Clean | Low-res | Blur | JPEG q20 | Crop off 3% | Turned 2° | Uneven light | Phone photo | CPU per board |
|---|---|---|---|---|---|---|---|---|---|---|
| chessimg2pos v2 | MIT | 42 | 42 | 42 | 42 | 41 | 42 | 42 | 42 | 41 ms |
| ChessQ Nano | PolyForm Noncommercial | 42 | 17 | 39 | 42 | 42 | 42 | 41 | 35 | 22 ms |
| tsoj/Chess_diagram_to_FEN | MIT (trained partly on non-free piece sets) | 42 | 37 | 42 | 42 | 37 | 41 | 42 | 33 | 89 ms |
| fenshot | MIT | 13 | 3 | 6 | 13 | 5 | 3 | 13 | 2 | 5 ms |

An int8 copy of the chessimg2pos model (`onnxruntime.quantization.quantize_dynamic`) scored the
same in every column at 32 MB instead of 125 MB, but ran about 3 times slower on this CPU.

The synthetic pages come from our own renderer (`app/pipeline/synth.py`), whose pieces and
hatching don't look like a real book. Use the real set to judge a model.

### Small diagrams on a page (2027-01-02)

The tests above spoil the board after it is cut out. A small board on a page has another problem:
the board finder (`pipeline/layout.py`) closes the frame over 5 px to find it, and on a board under
about 230 px that also joins it to the caption above and the letters below. The outline is then up
to a square too tall, and the model reads every row from the wrong place, often with high
confidence. So `find_board` looks again at an enlarged copy when a board is narrower than 512 px.

Measured on 49 diagrams: the 47 in `fixtures-private/digital-pages/` (`answers.json` holds the
positions), each with its caption and some text around it, and two pictures of one more diagram.
Each was shrunk until the board had the width below, and saved as a JPEG. Exact boards out of 49
(48 at 250 px, as one picture is smaller than that):

| Board width | Before | After |
|---|---|---|
| 250 px | 48 of 48 | 48 of 48 |
| 200 px | 27 | 49 |
| 150 px | 30 | 49 |
| 110 px | 16 | 47 |

With blur, uneven light and a 2 degree turn as well, 780 readings in all: 525 exact before, 769
after. None of 85 pieces of page with text only was taken for a board, at five sizes. Looking again
takes about 0.04 s on a 4-core machine.

## How to run

```sh
cd backend
uv run python -m scripts.fetch_models
uv run python -m scripts.bench_board ../fixtures-private/diagrams
uv run python -m scripts.bench_board ../fixtures-private/diagrams --degrade photo
uv run pytest tests/test_real_diagrams.py tests/test_real_pages.py
```

To add a diagram, put the image in `fixtures-private/diagrams/` and add its piece placement
(the first field of the FEN) to `answers.json` there.
