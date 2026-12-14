# SPDX-License-Identifier: GPL-3.0-or-later
import io
from pathlib import Path

import pytest
from PIL import Image

from app.pipeline.board import (
    BoardModelReader,
    BoardResult,
    castling_rights,
    full_fen,
    looks_flipped,
    validate_placement,
)
from app.pipeline.errors import PipelineError
from app.pipeline.image import load_image
from app.pipeline.layout import split_page
from app.pipeline.side import side_from_first_move, side_from_marker, side_to_move
from app.pipeline.synth import render_page
from tests.fake_models import write_fake_board_model

SAMPLE = "8/3k4/8/3b1P1K/7P/6P1/8/8"


def png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_load_image_rejects_non_images() -> None:
    with pytest.raises(PipelineError) as e:
        load_image(b"not an image")
    assert e.value.code == "BAD_IMAGE"


@pytest.mark.parametrize("fmt", ["TIFF", "BMP", "GIF"])
def test_load_image_refuses_other_formats_before_decoding(fmt: str) -> None:
    buf = io.BytesIO()
    Image.new("RGB", (20, 20)).save(buf, fmt)
    with pytest.raises(PipelineError) as e:
        load_image(buf.getvalue())
    assert e.value.code == "BAD_IMAGE"


def test_load_image_strips_metadata() -> None:
    img = Image.new("RGB", (10, 10))
    exif = Image.Exif()
    exif[0x010F] = "Camera maker"
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=exif)
    loaded = load_image(buf.getvalue())
    assert not loaded.getexif()


def test_load_image_reads_iphone_heic() -> None:
    # Browsers other than Safari can't decode HEIC, so the server must (pillow-heif).
    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (200, 10, 10)).save(buf, "HEIF")
    img = load_image(buf.getvalue())
    assert img.size == (64, 48)
    assert img.mode == "RGB"


def test_layout_finds_board_marker_and_text() -> None:
    page = render_page(f"{SAMPLE} b - - 0 1")
    layout = split_page(load_image(png(page)))
    x0, y0, x1, y1 = layout.board_box
    assert abs((x1 - x0) - 486) < 8 and abs((y1 - y0) - 486) < 8
    assert layout.side_marker is not None and layout.side_marker.width > 50
    assert layout.text is not None and layout.text.height > 60
    assert layout.board.size == (768, 768)


def test_layout_handles_rotation_and_perspective() -> None:
    page = render_page(f"{SAMPLE} b - - 0 1").rotate(4, expand=True, fillcolor="white")
    layout = split_page(page)
    assert layout.board.size == (768, 768)


def test_layout_without_board() -> None:
    with pytest.raises(PipelineError) as e:
        split_page(Image.new("RGB", (600, 800), "white"))
    assert e.value.code == "BOARD_NOT_FOUND"


def test_board_model_reader_with_fake_model(tmp_path: Path) -> None:
    model = write_fake_board_model(tmp_path / "m.onnx", f"{SAMPLE} b - - 0 1", uncertain=["g3"])
    reader = BoardModelReader(model)
    assert reader.size == 256
    result = reader.read(Image.new("RGB", (500, 500), "white"))
    assert result.placement == SAMPLE
    assert result.low_confidence == ["g3"]
    assert len(result.confidence) == 64


def test_board_model_reader_uses_the_model_class_order(tmp_path: Path) -> None:
    # The model's classes are ".KQRBNPkqrbnp": a mixed-up order would swap pieces.
    fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    reader = BoardModelReader(write_fake_board_model(tmp_path / "m.onnx", fen))
    assert reader.read(Image.new("RGB", (300, 300))).placement == fen.split()[0]


def test_board_model_reader_rejects_other_models(tmp_path: Path) -> None:
    # e.g. the old ChessQ file, whose input is called "image"
    path = write_fake_board_model(tmp_path / "m.onnx", f"{SAMPLE} b - - 0 1", input_name="image")
    with pytest.raises(PipelineError) as e:
        BoardModelReader(path)
    assert e.value.code == "MODEL_MISSING"


def test_board_model_reader_missing_model(tmp_path: Path) -> None:
    with pytest.raises(PipelineError) as e:
        BoardModelReader(tmp_path / "nope.onnx")
    assert e.value.code == "MODEL_MISSING"


def test_board_result_compression() -> None:
    import numpy as np

    probs = np.zeros((64, 13), np.float32)
    probs[:, 0] = 1
    assert BoardResult.from_probs(probs).placement == "8/8/8/8/8/8/8/8"


@pytest.mark.parametrize(
    "placement, problem",
    [
        ("8/8/8/8/8/8/8/K7", "Black has 0 kings"),
        ("kK6/8/8/8/8/8/8/K7", "White has 2 kings"),
        ("k7/8/8/8/8/8/8/K5P1", "first or last rank"),
    ],
)
def test_validate_placement(placement: str, problem: str) -> None:
    with pytest.raises(PipelineError) as e:
        validate_placement(placement)
    assert problem in e.value.message


def test_castling_and_check() -> None:
    assert castling_rights("r3k2r/8/8/8/8/8/8/R3K2R") == "KQkq"
    assert castling_rights("r3k3/8/8/8/8/8/8/4K2R") == "Kq"
    assert castling_rights(SAMPLE) == "-"
    assert full_fen(SAMPLE, "b") == f"{SAMPLE} b - - 0 1"
    # Black to move while White's king is in check is impossible.
    with pytest.raises(PipelineError):
        full_fen("4k3/8/8/8/8/8/8/4r1K1", "b")


def test_flip_heuristic() -> None:
    assert not looks_flipped("4k3/pppp4/8/8/8/8/PPPP4/4K3")
    assert looks_flipped("4k3/PPPP4/8/8/8/8/pppp4/4K3")


@pytest.mark.parametrize(
    "text, side",
    [("25c\nB", "b"), ("W", "w"), ("White to move", "w"), ("Black to play", "b"), ("25c", None)],
)
def test_side_from_marker(text: str, side: str | None) -> None:
    assert side_from_marker(text) == side


@pytest.mark.parametrize(
    "move, side", [("1...Ke7", "b"), ("..Nf3", "b"), ("…Nf3", "b"), ("1 e4", "w"), ("1.e4", "w")]
)
def test_side_from_first_move(move: str, side: str) -> None:
    assert side_from_first_move(move) == side


def test_side_to_move_rules() -> None:
    assert side_to_move(SAMPLE, "25c\nB", "1...Ke7", "Ke7") == "b"
    assert side_to_move(SAMPLE, None, "1...Ke7", "Ke7") == "b"
    # Marker says W but the text starts with Black's move, legal only for Black.
    assert side_to_move(SAMPLE, "W", "1...Ke7", "Ke7") == "b"
    # No marker, no dots: legality decides (Kg6 only legal for White).
    assert side_to_move(SAMPLE, None, None, "Kg6") == "w"
    with pytest.raises(PipelineError):
        side_to_move(SAMPLE, None, None, None)
