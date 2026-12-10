# Board reading benchmark (M3)

Model: ChessQ Nano (`cq-nano-384-v6-onnx-fp32-r1.onnx`), CPU, onnxruntime.

## Real book diagrams

Six diagrams from real books, with positions checked by hand
(`fixtures-private/diagrams/`, not in the public repo because of copyright):
- open endgames
- a crowded middlegame
- the sample page

Measured 2026-12-09:

| Set | Boards | Exact board | Squares | Seconds per board |
|---|---|---|---|---|
| Real book diagrams | 6 | 100% | 100% | 0.04 |
| Synthetic (`--synthetic 50`) | 50 | 2% | 93.3% | 0.03 |

The synthetic pages come from our own renderer (`app/pipeline/synth.py`), whose pieces and
hatching don't look like a real book. The low score there says more about the renderer than the
model, so use the real set to judge the model.

`backend/tests/test_real_diagrams.py` checks the same set. It runs only where
`fixtures-private/diagrams/` exists, and the ChessQ part also needs the model.

## How to run

```sh
cd backend
uv run python -m scripts.fetch_models
uv run python -m scripts.bench_board ../fixtures-private/diagrams
uv run pytest tests/test_real_diagrams.py
```

To add a diagram, put the image in `fixtures-private/diagrams/` and add its piece placement
(the first field of the FEN) to `answers.json` there.
