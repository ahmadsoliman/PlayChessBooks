# M3: Board recognition and side to move

**Goal:** page image → board crop → FEN placement → side to move.

**Done when:** ChessQ Nano is benchmarked on ~50 book diagrams, and the sample diagram returns `8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1`.

## Research notes
- **ChessQ V6 Nano** ([chessqueries](https://github.com/JSeytre/chessqueries)): 11.7M params, 23.6 MB FP16 safetensors, ONNX FP32/INT8 available. Input: a **tight crop** with all 64 squares and piece tops, stretched to 384×384. Output: `logits[1,64,13]`, squares in FEN order a8→h1, classes `.PNBRQKpnbrqk`. Preprocessing: RGB, /255, ImageNet mean/std normalization, CHW float32.
- Run with `onnxruntime` 1.32 on CPU. Don't vendor the code or weights (PolyForm Noncommercial). A setup script downloads the ONNX file from Hugging Face and verifies its SHA-256 against a pinned value.
- **Domain risk:** ChessQ is trained on real-board photos. Printed diagrams are a different domain. The benchmark decides whether we keep it.
- Fallback: our own 13-class per-square CNN trained on synthetic diagrams (task M3-10). It also becomes the permanent replacement before monetizing.

## Tasks

### Layout split
- [x] **M3-01** Load image with Pillow (respect EXIF orientation, then strip EXIF), cap pixels (`Image.MAX_IMAGE_PIXELS`), convert to RGB.
- [x] **M3-02** Diagram detection with OpenCV: grayscale → adaptive threshold → contours → largest near-square quadrilateral; verify an 8×8 grid by projection profiles of edges. Return the four corners.
- [x] **M3-03** Perspective warp to a square crop (for phone photos); tight crop to the outer border.
- [x] **M3-04** Side-marker region: small text area to the left/right of the diagram at its top third (where "25c / B" sits). Crop it for M3-08.
- [x] **M3-05** Text region = page minus diagram and caption area; hand to M4.
- [ ] **M3-06** *(skipped for now, low value)* Debug output (dev only): annotated PNG with detected regions, written to a temp dir that is wiped like uploads.

### Board → FEN
- [x] **M3-07** `BoardReader` protocol + `ChessQNanoReader`: preprocessing exactly as the reference, ONNX inference, argmax → FEN placement, softmax → per-square confidence. Low-confidence squares (< 0.6) listed in the result.
- [x] **M3-08** Sanity checks (PRD §7.2): one king each, no pawns on ranks 1/8, ≤ 16 pieces and ≤ 8 pawns per side, non-mover not in check. Flipped-board heuristic.
- [x] **M3-09** Castling rights inference (only when king and rook are on home squares), no en passant.

### Side to move
- [x] **M3-10** Read the side marker: OCR the small crop (with the M4 text reader) and match `^[WB]$` / "White to move" / "Black to move".
- [x] **M3-11** Combine with the first-move rule from the parser (`1...`) and legality, per PRD §7.3. Expose `side_to_move(marker, first_move_token, board)`.

### Benchmark and fallback
- [ ] **M3-12** *Script done (`scripts/bench_board.py`, real folder or `--synthetic N`); needs the real ChessQ weights and ~50 book diagrams, which I can't download or get from here.* Collect ~50 diagrams from different books (private fixtures) + their true FENs. Script `models/bench_board.py` reports exact-board accuracy, per-square accuracy, latency on the reference server (4 vCPU / 8 GB, no GPU).
- [x] **M3-13** Synthetic diagram generator (`models/synth/`): render random legal-ish positions with several open chess fonts (check font licenses), hatched/grey/plain dark squares, borders, coordinates, plus augmentations. Used for the benchmark's public part and for training.
- [ ] **M3-14** *Waiting on the M3-12 benchmark.* If ChessQ < 95% exact boards: train the fallback CNN (PyTorch, export ONNX, ~1 MB) on synthetic data, evaluate on the same benchmark, ship as `BOARD_READER=cnn`. Training/eval scripts in `models/`.
- [x] **M3-15** Tests: layout detection on synthetic pages; FEN for the sample (private fixture, skipped in public CI if missing); sanity-check unit tests.
