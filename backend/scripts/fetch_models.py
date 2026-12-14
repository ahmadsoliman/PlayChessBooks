# SPDX-License-Identifier: GPL-3.0-or-later
"""Download the board model: chessimg2pos v2 (MIT, https://github.com/mdicio/chessimg2pos).

    uv run python -m scripts.fetch_models

The release zip holds board.onnx (the board reader we use) and locator.onnx (a board finder we
don't need: layout.py finds the board). The zip and board.onnx are both checked against their
known SHA-256, so a changed or tampered download fails the build instead of reaching production.

Set BOARD_MODEL_ZIP_URL to use another release, with BOARD_MODEL_ZIP_SHA256 to verify it (empty:
not verified).
"""

import hashlib
import os
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from app.settings import get_settings

DEFAULT_URL = (
    "https://github.com/mdicio/chessimg2pos/releases/download/v0.2.0/chessimg2pos-v2-onnx.zip"
)
# As pinned by chessimg2pos itself (v2/weights.py), checked 2026-12-14.
DEFAULT_ZIP_SHA256 = "920df90f3192cdcb8cd2e167ae1c54124d8cf54263ddf4b894b43534420fdb05"
DEFAULT_BOARD_SHA256 = "70fd69526f0bfe3751cbe25c5ab9d180f4c193f145792237d8b05f6fe32b0410"
MEMBER = "board.onnx"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    url = os.environ.get("BOARD_MODEL_ZIP_URL") or DEFAULT_URL
    custom = url != DEFAULT_URL
    zip_sha = os.environ.get("BOARD_MODEL_ZIP_SHA256") or (None if custom else DEFAULT_ZIP_SHA256)
    board_sha = None if custom else DEFAULT_BOARD_SHA256
    dst = Path(get_settings().board_model_path)
    if dst.exists() and board_sha and sha256(dst) == board_sha:
        print(f"Already there: {dst}")
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {url}\n  -> {dst}")
    with tempfile.TemporaryDirectory(dir=dst.parent) as tmp:
        zpath = Path(tmp) / "model.zip"
        urllib.request.urlretrieve(url, zpath)
        got = sha256(zpath)
        if zip_sha and got != zip_sha:
            sys.exit(f"SHA-256 mismatch for the zip: got {got}, expected {zip_sha}")
        with zipfile.ZipFile(zpath) as z:
            z.extract(MEMBER, tmp)
        model = Path(tmp) / MEMBER
        got = sha256(model)
        if board_sha and got != board_sha:
            sys.exit(f"SHA-256 mismatch for {MEMBER}: got {got}, expected {board_sha}")
        model.replace(dst)
    print(f"OK, {MEMBER} sha256 {got}")
    if not zip_sha:
        print("Pin this release with BOARD_MODEL_ZIP_SHA256 so later downloads are verified.")


if __name__ == "__main__":
    main()
