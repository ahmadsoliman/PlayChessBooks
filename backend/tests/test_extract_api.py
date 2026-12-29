# SPDX-License-Identifier: GPL-3.0-or-later
"""Extract API and jobs (M5-12..M5-17) with stub readers."""

import io
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.api.deps import Services
from app.jobs import JobStore, RateLimiter
from app.main import create_app
from app.pipeline.board import BoardResult
from app.pipeline.errors import PipelineError
from app.pipeline.run import Readers
from app.pipeline.synth import render_page
from app.providers.prompts import READ_MARKER
from app.settings import Settings

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE_FEN = "8/3k4/8/3b1P1K/7P/6P1/8/8 b - - 0 1"
SAMPLE_MD = (FIXTURES / "bishop-vs-pawns.md").read_text()


class StubBoard:
    def __init__(self, placement: str = SAMPLE_FEN.split()[0]) -> None:
        self.placement = placement

    def read(self, board_crop: Image.Image) -> BoardResult:
        return BoardResult(self.placement)


class StubText:
    def __init__(self, name: str, markdown: str, delay: float = 0) -> None:
        self.name = name
        self.markdown = markdown
        self.delay = delay
        self.calls = 0

    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        import asyncio

        if prompt == READ_MARKER:
            return "25c\nB"
        self.calls += 1
        await asyncio.sleep(self.delay)
        return self.markdown


def page_png() -> bytes:
    buf = io.BytesIO()
    render_page(SAMPLE_FEN.split()[0]).save(buf, "PNG")
    return buf.getvalue()


def make_client(
    tmp_path: Path, readers: Readers, rate: str = "100/hour", timeout: float = 30
) -> tuple[TestClient, Services]:
    settings = Settings(tmp_dir=str(tmp_path), rate_limit_per_ip=rate, job_timeout_s=timeout)
    services = Services(
        settings, JobStore(str(tmp_path), timeout), RateLimiter(rate), lambda: readers
    )
    return TestClient(create_app(services)), services


def wait(client: TestClient, job_id: str) -> dict[str, Any]:
    for _ in range(200):
        body: dict[str, Any] = client.get(f"/api/v1/jobs/{job_id}").json()
        if body["status"] in ("done", "error"):
            return body
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def post(client: TestClient, data: bytes) -> Any:
    return client.post("/api/v1/extract", files={"image": ("page.png", data, "image/png")})


def test_extract_end_to_end(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)))
    with client:
        r = post(client, page_png())
        assert r.status_code == 202
        body = wait(client, r.json()["jobId"])
    assert body["status"] == "done", body
    lesson = body["lesson"]
    assert lesson["startFen"] == SAMPLE_FEN
    assert lesson["headers"]["White"] == "Nakamura"
    assert lesson["source"]["diagramLabel"] == "25c"
    assert "2. Kg5 $2 ( { The winning idea was } 2. Kg6 $1" in " ".join(body["pgn"].split())
    assert list(tmp_path.iterdir()) == []  # the upload is gone


def test_fallback_reader_used_when_the_first_reading_has_notes(tmp_path: Path) -> None:
    bad = StubText("local_ocr", "**1...Ke7 2 Kg5 Ke3**")
    good = StubText("gemini", SAMPLE_MD)
    client, services = make_client(tmp_path, Readers(StubBoard(), bad, good))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done"
    assert good.calls == 1
    assert job.analysis is not None and job.analysis.text_reader == "gemini"


class FailingText(StubText):
    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        if prompt == READ_MARKER:
            return "25c\nB"
        self.calls += 1
        raise PipelineError("PROVIDER_ERROR", "The LlamaParse text reader failed.")


def test_fallback_reader_used_when_the_first_reader_fails(tmp_path: Path) -> None:
    down = FailingText("llamaparse", "")
    good = StubText("gemini", SAMPLE_MD)
    client, services = make_client(tmp_path, Readers(StubBoard(), down, good))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done", body
    assert down.calls == 1 and good.calls == 1
    assert job.analysis is not None and job.analysis.text_reader == "gemini"


class NoAccessText(StubText):
    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        if prompt == READ_MARKER:
            return "25c\nB"
        self.calls += 1
        raise PipelineError("NO_ACCESS", "You've used your free lessons.")


def test_no_access_stops_the_reading_without_trying_other_readers(tmp_path: Path) -> None:
    """Free lessons used and no plan: the user is told so, not handed an empty lesson."""
    locked = NoAccessText("llamaparse", "")
    other = StubText("gemini", SAMPLE_MD)
    client, _ = make_client(tmp_path, Readers(StubBoard(), locked, other))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["status"] == "error", body
    assert body["error"]["code"] == "NO_ACCESS"
    assert locked.calls == 1 and other.calls == 0


def test_two_readings_with_different_misreads_are_combined(tmp_path: Path) -> None:
    first = StubText("llamaparse", SAMPLE_MD.replace("**6 g5! ♗c2", "**6 g6! ♗c2"))
    second = StubText("gemini", SAMPLE_MD.replace("8 ♔g4 ♗b1", "8 ♔g4 ♗b7"))
    client, services = make_client(tmp_path, Readers(StubBoard(), first, second))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done", body
    assert body["lesson"]["readingNotes"] == []
    assert job.analysis is not None
    assert job.analysis.text_reader in ("llamaparse+gemini", "gemini+llamaparse")
    assert "6. g5 $1 Bc2" in " ".join(body["pgn"].split())
    assert "12. Ke7 Bb3" in " ".join(body["pgn"].split())


def test_cross_check_takes_the_second_readers_moves(tmp_path: Path) -> None:
    first = StubText("llamaparse", SAMPLE_MD.replace("12 ♔e7 ♗b3", "12 ♔e7 ♗a2"))
    second = StubText("gemini", SAMPLE_MD.replace("**", ""))
    readers = Readers(StubBoard(), first, second, cross_check=True)
    client, services = make_client(tmp_path, readers)
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done", body
    assert first.calls == 1 and second.calls == 1
    assert body["lesson"]["readingNotes"] == []
    assert "12. Ke7 Bb3" in " ".join(body["pgn"].split())
    assert job.analysis is not None and job.analysis.text_reader == "llamaparse+gemini"


def test_cross_check_off_reads_a_clean_page_once(tmp_path: Path) -> None:
    first = StubText("llamaparse", SAMPLE_MD)
    second = StubText("gemini", SAMPLE_MD)
    client, _ = make_client(tmp_path, Readers(StubBoard(), first, second))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["status"] == "done", body
    assert first.calls == 1 and second.calls == 0


def test_unreadable_move_gives_a_lesson_with_a_note(tmp_path: Path) -> None:
    text = StubText("local_ocr", "**1...Ke7 2 Kg5 Ke3**\n\nWhite wins.")
    client, _ = make_client(tmp_path, Readers(StubBoard(), text))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["status"] == "done", body
    lesson = body["lesson"]
    assert lesson["startFen"] == SAMPLE_FEN
    [note] = lesson["readingNotes"]
    assert note["kind"] == "illegalMove"
    assert note["move"] == "2...Ke3"
    # The game stops after 2 Kg5, and the unread move stays in the text there.
    kg5 = lesson["root"]["children"][0]["children"][0]
    assert kg5["san"] == "Kg5" and note["nodeId"] == kg5["id"]
    assert kg5["children"] == []
    text_after = " ".join(s["text"] for b in kg5["comment"] for s in b["segments"])
    assert "Ke3" in text_after and "White wins." in text_after
    assert list(tmp_path.iterdir()) == []


def test_text_without_moves_gives_the_position_with_the_text(tmp_path: Path) -> None:
    text = StubText("local_ocr", "A quiet position. Nothing in bold here.")
    client, _ = make_client(tmp_path, Readers(StubBoard(), text))
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["status"] == "done", body
    lesson = body["lesson"]
    assert lesson["root"]["children"] == []
    assert lesson["intro"]
    assert [n["kind"] for n in lesson["readingNotes"]] == ["noMainLine"]


def test_bad_board_has_no_partial(tmp_path: Path) -> None:
    client, _ = make_client(
        tmp_path, Readers(StubBoard("8/8/8/8/8/8/8/8"), StubText("x", SAMPLE_MD))
    )
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["error"]["code"] == "BOARD_INVALID"
    assert "partial" not in body


def test_timeout_deletes_upload(tmp_path: Path) -> None:
    slow = StubText("local_ocr", SAMPLE_MD, delay=5)
    client, _ = make_client(tmp_path, Readers(StubBoard(), slow), timeout=0.3)
    with client:
        body = wait(client, post(client, page_png()).json()["jobId"])
    assert body["error"]["code"] == "TIMEOUT"
    assert list(tmp_path.iterdir()) == []


def test_rejects_non_images_and_large_files(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    with client:
        body = wait(client, post(client, b"not an image").json()["jobId"])
        assert body["error"]["code"] == "BAD_IMAGE"
        big = post(client, b"0" * (11 * 1024 * 1024))
        assert big.status_code == 413
        assert (
            client.post(
                "/api/v1/extract", data={"style": "x"}, files={"image": ("p.png", page_png())}
            ).status_code
            == 400
        )


def test_rate_limit(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)), rate="2/hour")
    with client:
        codes = [post(client, page_png()).status_code for _ in range(3)]
    assert codes == [202, 202, 429]


def test_an_open_request_waits_for_news(tmp_path: Path) -> None:
    """On Cloud Run the open request keeps the reading going: it may not answer before there is
    news, and an app that sends no step gets the same."""
    slow = StubText("local_ocr", SAMPLE_MD, delay=0.5)
    client, _ = make_client(tmp_path, Readers(StubBoard(), slow))
    with client:
        url = f"/api/v1/jobs/{post(client, page_png()).json()['jobId']}"
        answers = [client.get(url).json()]
        while answers[-1]["status"] not in ("done", "error"):
            assert len(answers) < 10
            answers.append(client.get(url).json())
        states = [(a["status"], a.get("step")) for a in answers]
        assert states[-1][0] == "done"
        assert len(set(states)) == len(states)  # never the same news twice


def test_a_step_the_client_missed_comes_at_once(tmp_path: Path) -> None:
    slow = StubText("local_ocr", SAMPLE_MD, delay=2)
    client, services = make_client(tmp_path, Readers(StubBoard(), slow))
    with client:
        job_id = post(client, page_png()).json()["jobId"]
        job = services.jobs.jobs[job_id]
        while job.step != "text":
            time.sleep(0.02)
        t0 = time.monotonic()
        body = client.get(f"/api/v1/jobs/{job_id}?step=layout").json()
        assert body["step"] == "text"
        assert time.monotonic() - t0 < 1


def test_unknown_job_is_404(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    assert client.get("/api/v1/jobs/nope").status_code == 404


def test_missing_model_is_503(tmp_path: Path) -> None:
    def readers() -> Readers:
        raise PipelineError("MODEL_MISSING", "no model")

    settings = Settings(tmp_dir=str(tmp_path))
    services = Services(settings, JobStore(str(tmp_path), 5), RateLimiter("5/hour"), readers)
    client = TestClient(create_app(services))
    assert post(client, page_png()).status_code == 503


def test_sweeper_removes_old_uploads(tmp_path: Path) -> None:
    store = JobStore(str(tmp_path), 5)
    old = tmp_path / "x.upload"
    old.write_bytes(b"1")
    assert store.sweep_files(max_age_s=0) == 0 or not old.exists()
    old.write_bytes(b"1")
    import os

    os.utime(old, (0, 0))
    assert store.sweep_files() == 1


@pytest.mark.parametrize("spec", ["20/hour", "1/second", "5/day"])
def test_rate_limiter_spec(spec: str) -> None:
    limiter = RateLimiter(spec)
    n = int(spec.split("/")[0])
    assert all(limiter.allow("a") for _ in range(n))
    assert not limiter.allow("a")
    assert limiter.allow("b")


def test_board_endpoint_reads_only_the_board(tmp_path: Path) -> None:
    text = StubText("local_ocr", SAMPLE_MD)
    client, _ = make_client(tmp_path, Readers(StubBoard(), text))
    with client:
        r = client.post("/api/v1/board", files={"image": ("p.png", page_png(), "image/png")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["fen"] == SAMPLE_FEN  # "B" read from the marker
    assert body["sideKnown"] is True
    assert body["lowConfidence"] == []
    x0, y0, x1, y1 = body["boardBox"]  # where the diagram is, as fractions of the photo
    assert 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1
    assert text.calls == 0  # the page text is not read
    assert list(tmp_path.iterdir()) == []


def test_board_endpoint_returns_an_illegal_board_for_fixing(tmp_path: Path) -> None:
    # Both kings in check from each other's rooks: not legal for either side.
    client, _ = make_client(
        tmp_path, Readers(StubBoard("r3k3/8/8/8/8/8/8/R3K3"), StubText("x", ""))
    )
    with client:
        r = client.post("/api/v1/board", files={"image": ("p.png", page_png(), "image/png")})
    assert r.status_code == 200
    assert r.json()["fen"].startswith("r3k3/8/8/8/8/8/8/R3K3 ")


def test_extract_with_confirmed_position_skips_the_board(tmp_path: Path) -> None:
    class FailingBoard:
        def read(self, board_crop: Image.Image) -> BoardResult:
            raise AssertionError("the board must not be read again")

    client, _ = make_client(tmp_path, Readers(FailingBoard(), StubText("x", SAMPLE_MD)))
    with client:
        r = client.post(
            "/api/v1/extract",
            data={"startFen": SAMPLE_FEN},
            files={"image": ("p.png", page_png(), "image/png")},
        )
        body = wait(client, r.json()["jobId"])
    assert body["status"] == "done", body
    assert body["lesson"]["startFen"] == SAMPLE_FEN


START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"


class SeenText(StubText):
    """Keeps the size of every image it was asked to read."""

    def __init__(self, name: str, markdown: str) -> None:
        super().__init__(name, markdown)
        self.sizes: list[tuple[int, int]] = []

    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        self.sizes.append(image.size)
        return await super().read_markdown(image, prompt)


def text_only_png() -> bytes:
    """A part of a page with text and no diagram."""
    img = Image.new("RGB", (900, 400), "white")
    d = ImageDraw.Draw(img)
    for i in range(6):
        d.text((40, 40 + 50 * i), "1 e4 e5 2 Nf3 Nc6 3 Bb5 and White is a little better.", fill=0)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def read_without_board(tmp_path: Path, text: StubText, start_fen: str | None) -> dict[str, Any]:
    client, _ = make_client(tmp_path, Readers(StubBoard(), text))
    with client:
        r = client.post(
            "/api/v1/extract",
            data={"startFen": start_fen} if start_fen else {},
            files={"image": ("p.png", text_only_png(), "image/png")},
        )
        return wait(client, r.json()["jobId"])


def test_text_without_a_diagram_is_read_from_the_chosen_position(tmp_path: Path) -> None:
    text = SeenText("x", "**1 e4 e5 2 ♘f3 ♘c6 3 ♗b5** and White is a little better.")
    body = read_without_board(tmp_path, text, START_FEN)
    assert body["status"] == "done", body
    assert body["lesson"]["startFen"] == START_FEN
    assert body["lesson"]["readingNotes"] == []
    assert "1. e4 e5 2. Nf3 Nc6 3. Bb5" in " ".join(body["pgn"].split())
    # The whole image is text, read once.
    assert text.sizes == [(900, 400)]


def test_text_whose_moves_do_not_fit_the_chosen_position_still_opens(tmp_path: Path) -> None:
    text = StubText("x", "**24 ♖xd7 ♖xd7 25 ♕xd7** and White is winning.")
    body = read_without_board(tmp_path, text, START_FEN)
    assert body["status"] == "done", body
    lesson = body["lesson"]
    assert lesson["startFen"].startswith(START_FEN.split(" - ")[0])
    assert lesson["root"]["children"] == []
    assert "illegalMove" in [n["kind"] for n in lesson["readingNotes"]]
    page = " ".join(r["text"] for p in lesson["reading"]["paragraphs"] for r in p)
    assert "White is winning." in page


def test_text_without_a_diagram_needs_a_chosen_position(tmp_path: Path) -> None:
    text = StubText("x", SAMPLE_MD)
    body = read_without_board(tmp_path, text, None)
    assert body["error"]["code"] == "BOARD_NOT_FOUND"
    assert text.calls == 0  # nothing was read, so nothing was counted


def test_extract_rejects_an_illegal_confirmed_position(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    with client:
        r = client.post(
            "/api/v1/extract",
            data={"startFen": "8/8/8/8/8/8/8/K7 w - - 0 1"},
            files={"image": ("p.png", page_png(), "image/png")},
        )
    assert r.status_code == 400
    assert "Black has no king" in r.json()["error"]["message"]


@pytest.mark.parametrize(
    ("fen", "problem"),
    [
        ("8/8/8/8/8/8/8/K7 w - - 0 1", "Black has no king"),
        ("k7/8/8/8/8/8/8/K6P w - - 0 1", "first or last rank"),
        ("k6R/8/8/8/8/8/8/K7 w - - 0 1", "not to move is in check"),
        ("r3k3/8/8/8/8/8/8/4K3 b KQkq - 0 1", "Castling rights"),
        ("not a fen", "not a valid FEN"),
    ],
)
def test_fen_problems(fen: str, problem: str) -> None:
    from app.pipeline.board import fen_problems

    assert any(problem in p for p in fen_problems(fen))


def test_fen_problems_legal() -> None:
    from app.pipeline.board import fen_problems

    assert fen_problems(SAMPLE_FEN) == []


def test_regions_endpoint(tmp_path: Path) -> None:
    from app.pipeline.synth import render_book_page

    page, boxes = render_book_page([SAMPLE_FEN, "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"])
    buf = io.BytesIO()
    page.save(buf, "PNG")
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    r = client.post("/api/v1/regions", files={"image": ("p.png", buf.getvalue(), "image/png")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert [x["kind"] for x in body["regions"]] == ["lesson", "lesson"]
    x0, y0, x1, y1 = body["regions"][0]["boardBox"]
    assert abs(x0 - boxes[0][0] / page.width) < 0.01 and abs(y0 - boxes[0][1] / page.height) < 0.01
    assert len(body["columns"]) == 1 and body["lead"] is None


def test_regions_gives_games_without_a_diagram(tmp_path: Path) -> None:
    import json

    from tests.pages import book_page

    page, items, _ = book_page(
        [[("title", "Smith - Jones"), ("text", "1.e4 e5 2.Nf3 Nc6"), ("lines", "4"),
          ("board", SAMPLE_FEN), ("text", "12.Kf4 Ke6"), ("lines", "4")]]
    )  # fmt: skip
    buf = io.BytesIO()
    page.save(buf, "PNG")
    w, h = page.size
    text = [
        {"text": i.text, "x0": i.box[0] / w, "y0": i.box[1] / h, "x1": i.box[2] / w,
         "y1": i.box[3] / h, "size": i.size / h}
        for i in items
    ]  # fmt: skip
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    r = client.post(
        "/api/v1/regions",
        files={"image": ("p.png", buf.getvalue(), "image/png")},
        data={"text": json.dumps(text)},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    diagram, game = body["regions"]
    assert game["boardBox"] is None and game["kind"] == "lesson"
    # The diagram in the game keeps its own region; its box is inside the game's.
    assert game["boxes"][0][1] < diagram["boardBox"][1] < game["boxes"][0][3]
    assert body["gameLead"] is None and body["rest"] == []


def test_regions_has_its_own_rate_limit(tmp_path: Path) -> None:
    client, services = make_client(
        tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)), rate="1/hour"
    )
    services.regions_limiter = RateLimiter("2/hour")
    files = {"image": ("p.png", page_png(), "image/png")}
    assert client.post("/api/v1/regions", files=files).status_code == 200
    assert client.post("/api/v1/regions", files=files).status_code == 200
    assert client.post("/api/v1/regions", files=files).status_code == 429
    assert post(client, page_png()).status_code == 202  # reading still has its token


def test_board_read_does_not_use_the_lesson_budget(tmp_path: Path) -> None:
    # The review step reads the board first: a lesson must cost one token, not two.
    client, services = make_client(
        tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)), rate="1/hour"
    )
    services.board_limiter = RateLimiter("2/hour")
    files = {"image": ("p.png", page_png(), "image/png")}
    with client:
        assert client.post("/api/v1/board", files=files).status_code == 200
        assert client.post("/api/v1/board", files=files).status_code == 200
        assert client.post("/api/v1/board", files=files).status_code == 429
        assert post(client, page_png()).status_code == 202


def test_regions_rejects_bad_page_text(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    r = client.post(
        "/api/v1/regions",
        files={"image": ("p.png", page_png(), "image/png")},
        data={"text": "not json"},
    )
    assert r.status_code == 400


def _layer(md: str) -> str:
    import json

    from tests.test_text_layer import layout_markdown

    return json.dumps([i.model_dump() for i in layout_markdown(md)])


def test_text_layer_is_read_before_ocr(tmp_path: Path) -> None:
    ocr = StubText("local_ocr", "nothing useful")
    client, services = make_client(tmp_path, Readers(StubBoard(), ocr))
    with client:
        r = client.post(
            "/api/v1/extract",
            files={"image": ("page.png", page_png(), "image/png")},
            data={"startFen": SAMPLE_FEN, "textLayer": _layer(SAMPLE_MD)},
        )
        body = wait(client, r.json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done", body
    assert body["lesson"]["headers"]["White"] == "Nakamura"
    assert body["lesson"]["readingNotes"] == []
    assert ocr.calls == 0
    assert job.analysis is not None and job.analysis.text_reader == "text_layer"


def test_broken_text_layer_falls_back_to_ocr(tmp_path: Path) -> None:
    ocr = StubText("local_ocr", SAMPLE_MD)
    client, services = make_client(tmp_path, Readers(StubBoard(), ocr))
    with client:
        r = client.post(
            "/api/v1/extract",
            files={"image": ("page.png", page_png(), "image/png")},
            data={"startFen": SAMPLE_FEN, "textLayer": _layer("**1...Ke7 2 Kg5 Ke3**")},
        )
        body = wait(client, r.json()["jobId"])
        job = next(iter(services.jobs.jobs.values()))
    assert body["status"] == "done"
    assert ocr.calls == 1
    assert job.analysis is not None and job.analysis.text_reader == "local_ocr"


def test_bad_text_layer_json_is_rejected(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    r = client.post(
        "/api/v1/extract",
        files={"image": ("page.png", page_png(), "image/png")},
        data={"textLayer": '[{"text": 1}]'},
    )
    assert r.status_code == 400


def test_extract_caps_the_text_layer(tmp_path: Path) -> None:
    import json

    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    run = {"text": "a", "x0": 0, "y0": 0, "x1": 1, "y1": 1, "size": 1}
    r = client.post(
        "/api/v1/extract",
        files={"image": ("p.png", page_png(), "image/png")},
        data={"textLayer": json.dumps([run] * 20_001)},
    )
    assert r.status_code == 400


@pytest.mark.parametrize(("reader", "asked"), [("local_ocr", 1), ("llamaparse", 0), ("gemini", 0)])
def test_unclear_marker_goes_only_to_a_free_reader(reader: str, asked: int) -> None:
    import asyncio

    import numpy as np

    from app.pipeline.layout import Layout
    from app.pipeline.run import _read_marker

    marker_calls = 0

    class Text(StubText):
        async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
            nonlocal marker_calls
            if prompt == READ_MARKER:
                marker_calls += 1
            return await super().read_markdown(image, prompt)

    blank = Image.new("RGB", (80, 120), "white")  # its shape says nothing
    quad = np.zeros((4, 2), dtype=np.float32)
    layout = Layout(quad, blank, blank, None, (0, 0, 1, 1))  # type: ignore[arg-type]
    asyncio.run(_read_marker(Readers(StubBoard(), Text(reader, "")), layout, blank))
    assert marker_calls == asked


class PartsText(StubText):
    """A reader that reads each image as the next part of the page."""

    def __init__(self, parts: list[str]) -> None:
        super().__init__("parts", "")
        self.parts = parts

    async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
        if prompt == READ_MARKER:
            return "25c\nB"
        self.calls += 1
        return self.parts[self.calls - 1]


def test_continuations_are_read_one_by_one_and_joined(tmp_path: Path) -> None:
    at = SAMPLE_MD.index("Black must hurry.")
    reader = PartsText([SAMPLE_MD[:at], SAMPLE_MD[at:]])
    client, _ = make_client(tmp_path, Readers(StubBoard(), reader))
    with client:
        r = client.post(
            "/api/v1/extract",
            data={"startFen": SAMPLE_FEN},
            files=[
                ("image", ("p.png", page_png(), "image/png")),
                ("continuations", ("c1.png", png_of_text(), "image/png")),
            ],
        )
        body = wait(client, r.json()["jobId"])
    assert body["status"] == "done", body
    assert reader.calls == 2
    assert not body["lesson"]["readingNotes"]
    assert "17. Kg6 1-0" in " ".join(body["pgn"].split())
    assert list(tmp_path.iterdir()) == []


def test_extract_caps_the_continuations(tmp_path: Path) -> None:
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("x", SAMPLE_MD)))
    with client:
        files = [("image", ("p.png", page_png(), "image/png"))] + [
            ("continuations", (f"c{i}.png", png_of_text(), "image/png")) for i in range(20)
        ]
        r = client.post("/api/v1/extract", files=files)
    assert r.status_code == 400 and "19 more parts" in r.json()["error"]["message"]


def test_a_lesson_of_20_parts(tmp_path: Path) -> None:
    """The parts are read a few at a time by a paid reader, and joined in their order."""
    import asyncio

    class Slow:
        name = "slow"
        at_once = 4
        calls = running = most = 0

        async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
            n, self.calls = self.calls, self.calls + 1
            self.running += 1
            self.most = max(self.most, self.running)
            await asyncio.sleep(0.02 if n % 2 else 0.05)
            self.running -= 1
            return SAMPLE_MD if n == 0 else f"Note number {n} of the book."

    reader = Slow()
    client, _ = make_client(tmp_path, Readers(StubBoard(), reader))
    with client:
        r = client.post(
            "/api/v1/extract",
            data={"startFen": SAMPLE_FEN},
            files=[("image", ("p.png", page_png(), "image/png"))]
            + [("continuations", (f"c{i}.png", png_of_text(), "image/png")) for i in range(19)],
        )
        body = wait(client, r.json()["jobId"])
    assert body["status"] == "done", body
    assert reader.calls == 20 and reader.most == 4
    text = " ".join(run["text"] for p in body["lesson"]["reading"]["paragraphs"] for run in p)
    at = [text.index(f"Note number {n} of") for n in range(1, 20)]
    assert at == sorted(at)


def png_of_text() -> bytes:
    from PIL import ImageDraw

    img = Image.new("RGB", (600, 200), "white")
    ImageDraw.Draw(img).text((10, 10), "the rest of the notes", fill="black")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_the_books_moves_correct_the_confirmed_side(tmp_path: Path) -> None:
    """The user left the side to move as guessed (White); the page starts "1...Ke7"."""
    client, _ = make_client(tmp_path, Readers(StubBoard(), StubText("local_ocr", SAMPLE_MD)))
    wrong = SAMPLE_FEN.replace(" b ", " w ")
    with client:
        r = client.post(
            "/api/v1/extract",
            files={"image": ("page.png", page_png(), "image/png")},
            data={"startFen": wrong},
        )
        lesson = wait(client, r.json()["jobId"])["lesson"]
    assert lesson["startFen"].split()[1] == "b"
    assert lesson["readingNotes"] == []
    assert lesson["reading"]["turn"]["switched"] is True


def reread(client: TestClient, lesson_id: str | None, fen: str | None = SAMPLE_FEN) -> Any:
    data = {k: v for k, v in {"rereadOf": lesson_id, "startFen": fen}.items() if v}
    r = client.post(
        "/api/v1/extract", files={"image": ("page.png", page_png(), "image/png")}, data=data
    )
    return wait(client, r.json()["jobId"]) if r.status_code == 202 else r


def test_a_page_is_read_again_once_per_lesson(tmp_path: Path) -> None:
    text = StubText("gemini", SAMPLE_MD)
    client, _ = make_client(tmp_path, Readers(StubBoard(), text))
    with client:
        assert reread(client, "l1")["status"] == "done"
        assert text.calls == 1
        again = reread(client, "l1")
        assert again["error"]["code"] == "REREAD_USED"
        assert text.calls == 1  # refused before the reader is called
        assert reread(client, "l2")["status"] == "done"  # another lesson has its own
        assert reread(client, None)["status"] == "done"  # and new pages are not affected
        assert reread(client, "l3", fen=None).status_code == 400


def test_a_reread_with_a_failing_reader_still_uses_the_fallback(tmp_path: Path) -> None:
    good = StubText("llamaparse", SAMPLE_MD)
    client, _ = make_client(tmp_path, Readers(StubBoard(), FailingText("gemini", ""), good))
    with client:
        assert reread(client, "l1")["status"] == "done"
        assert good.calls == 1
