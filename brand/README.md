# Logo and icons

- `source/` the original logo pictures: `logo-light.png` (light theme), `logo-dark.png`
  (dark theme), `logo-wordmark.jpg` (book with "PLAY CHESS BOOKS .site").
- `make_assets.py` cuts them out and writes the header marks, wordmark and app icons into
  `frontend/public` (`python3 brand/make_assets.py`, needs Pillow, numpy and scipy).
- `favicon.svg` is a simplified hand-drawn book for tab icons (the full logo is a blur at
  16 px); it switches to light lines in a dark browser. Copy it to `frontend/public/` after a
  change and remake `favicon.ico` (16, 32, 48 px) from it.
- `frontend/scripts/og-image.mjs` draws the default link preview; `share-images.mjs` puts the
  mark on the content pages' previews.
