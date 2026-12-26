# SPDX-License-Identifier: GPL-3.0-or-later
"""Benchmark a text reader on pages with ground truth (M4-10).

Usage:
    uv run python -m scripts.bench_text DIR [--reader local_ocr|gemini|llamaparse] [--save OUT]

DIR holds pairs ``name.png`` (a full page or just its text) + ``name.md`` (the expected
markdown of the text below the diagram). Prints SAN
token accuracy, bold-run F1 and seconds per page. Real book pages are
copyrighted: keep them outside the repository (fixtures-private/).
``--save OUT`` writes each raw reading to ``OUT/name.md`` (e.g. pages/llamaparse-out/), so
tests can replay a reader's real quirks offline.
"""

from __future__ import annotations

import argparse
import asyncio
import re
import shutil
import subprocess
import time
from collections.abc import Awaitable, Callable
from pathlib import Path

from PIL import Image

from app.pipeline.errors import PipelineError
from app.pipeline.layout import split_page
from app.providers.text_readers import (
    DailyCap,
    GeminiReader,
    LlamaParseReader,
    LocalOcrReader,
    TextReader,
    read_page,
)
from app.settings import get_settings
from app.text.normalized import NormalizedText, normalize_text, parse_markdown

SAN = re.compile(r"(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?[!?]*")


def san_tokens(text: str) -> list[str]:
    return SAN.findall(normalize_text(text))


def bold_spans(doc: NormalizedText) -> set[str]:
    return {r.text.strip() for p in doc.paragraphs for r in p if r.bold and r.text.strip()}


def lcs(a: list[str], b: list[str]) -> int:
    prev = [0] * (len(b) + 1)
    for x in a:
        cur = [0]
        for j, y in enumerate(b):
            cur.append(prev[j] + 1 if x == y else max(prev[j + 1], cur[j]))
        prev = cur
    return prev[-1]


def f1(expected: set[str], got: set[str]) -> float:
    if not expected and not got:
        return 1.0
    hit = len(expected & got)
    if hit == 0:
        return 0.0
    p, r = hit / len(got), hit / len(expected)
    return 2 * p * r / (p + r)


def gcloud_tokens(project: str) -> Callable[[], Awaitable[tuple[str, str | None]]]:
    """Access tokens from the signed-in gcloud CLI, so a benchmark on a laptop needs no
    `gcloud auth application-default login`. The project pays for the calls."""

    async def tokens() -> tuple[str, str | None]:
        out = await asyncio.to_thread(
            subprocess.run,
            ["gcloud", "auth", "print-access-token"],
            capture_output=True,
            text=True,
            check=True,
        )
        return out.stdout.strip(), project or None

    return tokens


def make_reader(kind: str) -> TextReader:
    s = get_settings()
    if kind == "gemini":
        if s.gemini_api_key is None:
            raise SystemExit("GEMINI_API_KEY is not set")
        level = None if s.gemini_thinking_level == "none" else s.gemini_thinking_level
        return GeminiReader(
            s.gemini_api_key.get_secret_value(),
            s.gemini_model,
            DailyCap(10_000),
            level,
            structured=s.gemini_structured,
        )
    if kind == "llamaparse":
        if s.llama_cloud_api_key is None:
            raise SystemExit("LLAMA_CLOUD_API_KEY is not set")
        return LlamaParseReader(
            s.llama_cloud_api_key.get_secret_value(),
            DailyCap(10_000),
            base_url=s.llamaparse_base_url,
            tier=s.llamaparse_tier,
            version=s.llamaparse_version,
            timeout_s=s.llamaparse_timeout_s,
        )
    if kind in ("google", "google_docai", "google_vision"):
        from app.providers.google_ocr import GoogleOcrReader

        mode = {"google_docai": "docai", "google_vision": "vision"}.get(kind, s.google_ocr_mode)
        tokens = gcloud_tokens(s.google_ocr_project) if shutil.which("gcloud") else None
        return GoogleOcrReader(
            mode,
            DailyCap(10_000),
            project=s.google_ocr_project,
            location=s.google_ocr_location,
            processor=s.google_ocr_processor,
            timeout_s=s.google_ocr_timeout_s,
            tokens=tokens,
        )
    return LocalOcrReader(s.ocr_url, s.text_reader_model, s.ocr_timeout_s)


def text_crop(img: Image.Image) -> Image.Image:
    """The text below the diagram for a full page; the image itself for a text crop."""
    try:
        return split_page(img).text or img
    except PipelineError:
        return img


async def run(directory: Path, kind: str, save: Path | None = None) -> None:
    reader = make_reader(kind)
    if save is not None:
        save.mkdir(parents=True, exist_ok=True)
    rows = []
    for png in sorted(directory.glob("*.png")):
        truth = png.with_suffix(".md").read_text(encoding="utf-8")
        start = time.perf_counter()
        got = (await read_page(reader, text_crop(Image.open(png)))).markdown
        seconds = time.perf_counter() - start
        if save is not None:
            (save / png.with_suffix(".md").name).write_text(got, encoding="utf-8")
        exp_t, got_t = san_tokens(truth), san_tokens(got)
        acc = lcs(exp_t, got_t) / max(len(exp_t), 1)
        bold = f1(bold_spans(parse_markdown(truth)), bold_spans(parse_markdown(got)))
        rows.append((png.name, acc, bold, seconds))
        print(f"{png.name:30} san={acc:.3f} bold_f1={bold:.3f} {seconds:.1f}s")
    if rows:
        n = len(rows)
        print(
            f"\nmean san={sum(r[1] for r in rows) / n:.3f} "
            f"bold_f1={sum(r[2] for r in rows) / n:.3f} "
            f"s/page={sum(r[3] for r in rows) / n:.1f}"
        )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("directory", type=Path)
    ap.add_argument("--reader", choices=["local_ocr", "gemini", "llamaparse"], default="local_ocr")
    ap.add_argument("--save", type=Path, help="write each raw reading to SAVE/name.md")
    args = ap.parse_args()
    asyncio.run(run(args.directory, args.reader, args.save))


if __name__ == "__main__":
    main()
