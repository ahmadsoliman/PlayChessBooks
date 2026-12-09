# SPDX-License-Identifier: GPL-3.0-or-later
"""Download the optional ChessQ board model (PolyForm Noncommercial 1.0.0).

The weights are NOT part of this GPL repository. By running this script you accept the
ChessQ license: https://huggingface.co/joelseytre/chessq-lite#license
Commercial use is not licensed.

    uv run python -m scripts.fetch_models

Set CHESSQ_MODEL_URL to use another ChessQ ONNX export and CHESSQ_MODEL_SHA256 to verify it.
"""

import hashlib
import os
import sys
import urllib.request
from pathlib import Path

from app.settings import get_settings

DEFAULT_URL = (
    "https://huggingface.co/joelseytre/chessq-lite/resolve/main/cq-nano-384-v6-onnx-fp32-r1.onnx"
)


def main() -> None:
    url = os.environ.get("CHESSQ_MODEL_URL", DEFAULT_URL)
    expected = os.environ.get("CHESSQ_MODEL_SHA256")
    dst = Path(get_settings().chessq_model_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {url}\n  -> {dst}")
    print(
        "ChessQ models are licensed PolyForm Noncommercial 1.0.0. Commercial use is not licensed."
    )
    tmp = dst.with_suffix(".part")
    urllib.request.urlretrieve(url, tmp)
    digest = hashlib.sha256(tmp.read_bytes()).hexdigest()
    if expected and digest != expected:
        tmp.unlink()
        sys.exit(f"SHA-256 mismatch: got {digest}, expected {expected}")
    tmp.rename(dst)
    print(f"OK, sha256 {digest}")
    if not expected:
        print("Pin this hash with CHESSQ_MODEL_SHA256 so later downloads are verified.")


if __name__ == "__main__":
    main()
