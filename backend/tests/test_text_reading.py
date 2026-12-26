# SPDX-License-Identifier: GPL-3.0-or-later
import asyncio
import json
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from PIL import Image
from pydantic import SecretStr

from app.api.deps import LOCAL_USER
from app.pipeline.errors import PipelineError
from app.providers.text_readers import (
    DailyCap,
    GeminiReader,
    LocalOcrReader,
    build_readers,
    read_text,
)
from app.settings import Settings
from app.text.normalized import normalize_text, parse_markdown


@pytest.mark.parametrize(
    "raw, clean",
    [
        ("1…♔e7", "1...Ke7"),
        ("2 ♔g6! ♔f8", "2 Kg6! Kf8"),
        ("5…♗e4!, preventing g5", "5...Be4!, preventing g5"),
        ("1. . . Kf7", "1...Kf7"),
        ("..♘f3", "...Nf3"),
        ("17 ♔g6 1–0", "17 Kg6 1-0"),
        ("½–½", "1/2-1/2"),
        ("0-0-0 and 0-0", "O-O-O and O-O"),
        ("White’s king", "White's king"),
        ("♚♛♜♝♞♟", "KQRBN"),
    ],
)
def test_normalize_text(raw: str, clean: str) -> None:
    assert normalize_text(raw) == clean


def test_parse_markdown_keeps_bold_and_paragraphs() -> None:
    md = (
        "The result of bishop vs three connected\npawns varies.\n\n"
        "**1…♔e7**\n\nThreatening to draw by …♔f7.\n\n"
        "**2 ♔g5?**\n\nWhite could have won by 2 ♔g6! ♔f8 (2…♗f7+ 3 ♔g7)\n"
        "and the g-pawn pro-\nmotes."
    )
    text = parse_markdown(md)
    assert len(text.paragraphs) == 5
    assert text.paragraphs[0][0].text == "The result of bishop vs three connected pawns varies."
    assert text.paragraphs[1][0].bold and text.paragraphs[1][0].text == "1...Ke7"
    assert text.paragraphs[2][0].text == "Threatening to draw by ...Kf7."
    assert text.paragraphs[4][0].text.endswith("and the g-pawn promotes.")
    assert "(2...Bf7+ 3 Kg7)" in text.paragraphs[4][0].text


def test_parse_markdown_inline_bold_and_italics() -> None:
    text = parse_markdown("*Malmö 2005*\n\n**6 g5!** text after")
    assert text.paragraphs[0][0].text == "Malmö 2005"
    assert [(r.text, r.bold) for r in text.paragraphs[1]] == [
        ("6 g5!", True),
        (" text after", False),
    ]


def test_local_ocr_reader_calls_openai_compatible_api() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "**1…♔e7**"}}]})

    reader = LocalOcrReader("http://ocr:8080/", "m", transport=httpx.MockTransport(handler))
    text = asyncio.run(read_text(reader, Image.new("RGB", (20, 20), "white")))
    assert seen["url"] == "http://ocr:8080/v1/chat/completions"
    content = seen["body"]["messages"][0]["content"]
    assert content[0]["image_url"]["url"].startswith("data:image/png;base64,")
    assert text.paragraphs[0][0].text == "1...Ke7" and text.paragraphs[0][0].bold


def test_local_ocr_reader_errors() -> None:
    reader = LocalOcrReader(
        "http://ocr", "m", transport=httpx.MockTransport(lambda r: httpx.Response(500))
    )
    with pytest.raises(PipelineError) as e:
        asyncio.run(reader.read_markdown(Image.new("RGB", (5, 5))))
    assert e.value.code == "PROVIDER_ERROR"


def test_local_ocr_reader_unreachable() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Connection refused", request=request)

    reader = LocalOcrReader("http://localhost:8080", "m", transport=httpx.MockTransport(refuse))
    with pytest.raises(PipelineError) as e:
        asyncio.run(reader.read_markdown(Image.new("RGB", (8, 8))))
    assert e.value.code == "PROVIDER_ERROR"
    assert "not reachable" in e.value.message


def test_local_ocr_reader_sends_one_request_at_a_time() -> None:
    """The server reads one image at a time; a second request must wait in the backend, where
    its timeout has not started yet, and not on the server."""
    running = 0
    most = 0

    async def handler(request: httpx.Request) -> httpx.Response:
        nonlocal running, most
        running += 1
        most = max(most, running)
        await asyncio.sleep(0.01)
        running -= 1
        return httpx.Response(200, json={"choices": [{"message": {"content": "x"}}]})

    reader = LocalOcrReader("http://ocr", "m", transport=httpx.MockTransport(handler))

    async def three() -> list[str]:
        img = Image.new("RGB", (5, 5))
        return await asyncio.gather(*(reader.read_markdown(img) for _ in range(3)))

    assert asyncio.run(three()) == ["x", "x", "x"]
    assert asyncio.run(three()) == ["x", "x", "x"]  # a new event loop gets its own lock
    assert most == 1


def test_gemini_reader_with_fake_client() -> None:
    reader = GeminiReader("key", "gemini-test", DailyCap(1))
    calls: list[dict[str, Any]] = []

    async def fake_generate(**kw: Any) -> SimpleNamespace:
        calls.append(kw)
        return SimpleNamespace(text="**1…♔e7**")

    reader.client = SimpleNamespace(  # type: ignore[assignment]
        aio=SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate))
    )
    md = asyncio.run(reader.read_markdown(Image.new("RGB", (5, 5))))
    assert md == "**1…♔e7**"
    assert calls[0]["model"] == "gemini-test"
    assert calls[0]["config"].thinking_config.thinking_level == "MINIMAL"
    # The daily cap of 1 is now used up.
    with pytest.raises(PipelineError) as e:
        asyncio.run(reader.read_markdown(Image.new("RGB", (5, 5))))
    assert e.value.code == "RATE_LIMITED"


def test_build_readers_from_settings() -> None:
    main, fallback = build_readers(Settings(gemini_api_key=None))
    assert main.name == "local_ocr" and fallback is None
    main, fallback = build_readers(Settings(gemini_api_key=SecretStr("k")))
    assert main.name == "local_ocr" and fallback is not None and fallback.name == "gemini"
    main, fallback = build_readers(Settings(gemini_api_key=SecretStr("k"), text_reader="gemini"))
    assert main.name == "gemini" and fallback is None
    with pytest.raises(PipelineError):
        build_readers(Settings(gemini_api_key=None, text_reader="gemini"))


def test_gemini_is_capped_per_client() -> None:
    from app.providers.budget import MemoryBudget
    from app.providers.text_readers import CappedReader, DailyCapPerKey

    class Fake:
        name = "gemini"

        async def read_markdown(self, image: Image.Image, prompt: str = "") -> str:
            return "ok"

    cap = DailyCapPerKey(2)
    img = Image.new("RGB", (4, 4))
    alice = CappedReader(Fake(), MemoryBudget(cap, "1.1.1.1"))
    bob = CappedReader(Fake(), MemoryBudget(cap, "2.2.2.2"))
    assert asyncio.run(alice.read_markdown(img)) == "ok"
    assert asyncio.run(alice.read_markdown(img)) == "ok"
    with pytest.raises(PipelineError) as e:
        asyncio.run(alice.read_markdown(img))
    assert e.value.code == "RATE_LIMITED"
    assert asyncio.run(bob.read_markdown(img)) == "ok"  # another client has its own budget


def test_requests_get_gemini_capped_and_the_local_reader_untouched(tmp_path: Any) -> None:
    from app.api.deps import Services
    from app.jobs import JobStore, RateLimiter
    from app.pipeline.run import Readers
    from app.providers.budget import MemoryBudget
    from app.providers.text_readers import CappedReader

    local, gemini = SimpleNamespace(name="local_ocr"), SimpleNamespace(name="gemini")
    services = Services(
        Settings(tmp_dir=str(tmp_path)),
        JobStore(str(tmp_path), 5),
        RateLimiter("5/hour"),
        lambda: Readers(SimpleNamespace(), local, gemini),  # type: ignore[arg-type]
    )
    readers = services.readers_for("1.1.1.1", LOCAL_USER)
    assert readers.text is local
    assert isinstance(readers.fallback, CappedReader)
    assert isinstance(readers.fallback.budget, MemoryBudget)


def test_signed_in_users_paid_reads_are_counted_in_the_database(tmp_path: Any) -> None:
    from app.api.deps import Services
    from app.auth import SupabaseAuth, User
    from app.jobs import JobStore, RateLimiter
    from app.pipeline.run import Readers
    from app.providers.budget import MemoryBudget, SupabaseBudget
    from app.providers.text_readers import CappedReader

    def services(budget: str) -> Services:
        settings = Settings(
            tmp_dir=str(tmp_path),
            supabase_url="https://ref.supabase.co",
            supabase_publishable_key="sb_publishable_x",
            paid_read_budget=budget,  # type: ignore[arg-type]
        )
        return Services(
            settings,
            JobStore(str(tmp_path), 5),
            RateLimiter("5/hour"),
            lambda: Readers(SimpleNamespace(), SimpleNamespace(name="llamaparse")),  # type: ignore[arg-type]
            auth=SupabaseAuth("https://ref.supabase.co", "sb_publishable_x"),
        )

    user = User(id="u1", token="tok")
    text = services("database").readers_for("user:u1", user).text
    assert isinstance(text, CappedReader) and isinstance(text.budget, SupabaseBudget)
    assert text.budget.token == "tok"
    text = services("memory").readers_for("user:u1", user).text
    assert isinstance(text, CappedReader) and isinstance(text.budget, MemoryBudget)


def test_database_budget_calls_take_page_read_as_the_user() -> None:
    from app.providers.budget import SupabaseBudget

    seen: list[tuple[str, dict[str, str], dict[str, Any]]] = []
    answers: list[tuple[int, Any]] = [(200, 4), (200, -1), (500, {"message": "x"})]

    async def post(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, Any]:
        seen.append((url, headers, body))
        return answers.pop(0)

    budget = SupabaseBudget("https://ref.supabase.co/", "sb_publishable_x", "tok", post=post)
    assert asyncio.run(budget.take("llamaparse")) is True
    assert asyncio.run(budget.take("gemini", new_page=False)) is False
    with pytest.raises(PipelineError):  # fails closed when the count can't be checked
        asyncio.run(budget.take("llamaparse"))
    url, headers, body = seen[0]
    assert url == "https://ref.supabase.co/rest/v1/rpc/take_page_read"
    assert headers["Authorization"] == "Bearer tok"
    assert headers["apikey"] == "sb_publishable_x"
    assert body == {"p_reader": "llamaparse", "p_new_page": True}
    assert seen[1][2] == {"p_reader": "gemini", "p_new_page": False}


def test_database_budget_explains_no_access_and_signed_out(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """-2: free lessons used and no plan, so the user is offered the free week; -3: signed out."""
    from app.providers.budget import SupabaseBudget

    answers: list[tuple[int, Any]] = [(200, -2), (200, -3), (200, 0)]

    async def post(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, Any]:
        return answers.pop(0)

    budget = SupabaseBudget("https://ref.supabase.co", "k", "tok", post=post)
    with caplog.at_level("WARNING"), pytest.raises(PipelineError) as e:
        asyncio.run(budget.take("llamaparse"))
    assert e.value.code == "NO_ACCESS"
    assert "free week" in e.value.message
    assert "READ_NO_ACCESS reader=llamaparse" in caplog.text
    assert "DAILY_LIMIT_REACHED" not in caplog.text
    with pytest.raises(PipelineError) as e:
        asyncio.run(budget.take("llamaparse"))
    assert e.value.code == "AUTH_REQUIRED"
    assert asyncio.run(budget.take("llamaparse")) is True  # 0 reads left after this one


def test_database_budget_falls_back_to_take_paid_read_before_the_migration() -> None:
    """A database without take_page_read (404) still counts reads with take_paid_read."""
    from app.providers.budget import SupabaseBudget

    seen: list[str] = []
    answers: list[tuple[int, Any]] = [(404, {"code": "PGRST202"}), (200, True)]

    async def post(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, Any]:
        seen.append(url)
        return answers.pop(0)

    budget = SupabaseBudget("https://ref.supabase.co", "k", "tok", post=post)
    assert asyncio.run(budget.take("llamaparse")) is True
    assert seen == [
        "https://ref.supabase.co/rest/v1/rpc/take_page_read",
        "https://ref.supabase.co/rest/v1/rpc/take_paid_read",
    ]


def test_fallback_after_a_paid_reader_does_not_count_a_new_page(tmp_path: Any) -> None:
    """A cross-check or fallback reads a page the main reader already counted this month."""
    from app.api.deps import Services
    from app.jobs import JobStore, RateLimiter
    from app.pipeline.run import Readers
    from app.providers.text_readers import CappedReader

    def readers_with(main: str) -> Readers:
        services = Services(
            Settings(tmp_dir=str(tmp_path)),
            JobStore(str(tmp_path), 5),
            RateLimiter("5/hour"),
            lambda: Readers(  # type: ignore[arg-type]
                SimpleNamespace(), SimpleNamespace(name=main), SimpleNamespace(name="gemini")
            ),
        )
        return services.readers_for("1.1.1.1", LOCAL_USER)

    paid = readers_with("llamaparse")
    assert isinstance(paid.text, CappedReader) and paid.text.new_page is True
    assert isinstance(paid.fallback, CappedReader) and paid.fallback.new_page is False
    free = readers_with("local_ocr")
    assert isinstance(free.fallback, CappedReader) and free.fallback.new_page is True


def _llamaparse_api(
    statuses: list[str], result: dict[str, Any], seen: list[httpx.Request]
) -> httpx.MockTransport:
    """A fake LlamaParse API v2: upload, then `statuses` on each poll, then the result."""
    polls = iter(statuses)

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.method == "POST" and request.url.path == "/api/v2/parse/upload":
            return httpx.Response(200, json={"id": "job-1", "status": "PENDING"})
        if request.url.path == "/api/v2/parse/job-1":
            if request.method == "DELETE":
                return httpx.Response(200, json={"id": "job-1", "project_id": "p"})
            if request.url.params.get("expand") == "markdown":
                return httpx.Response(200, json={"job": {"status": "COMPLETED"}, **result})
            return httpx.Response(200, json={"job": {"id": "job-1", "status": next(polls)}})
        return httpx.Response(404)

    return httpx.MockTransport(handler)


def test_llamaparse_reader_uploads_polls_and_reads_markdown() -> None:
    from app.providers.text_readers import LlamaParseReader

    seen: list[httpx.Request] = []
    result = {
        "markdown": {
            "pages": [
                {"page_number": 1, "success": True, "markdown": "**1 Kg6** Ke8"},
                {"page_number": 2, "success": False, "error": "x"},
            ]
        }
    }
    reader = LlamaParseReader(
        "secret",
        DailyCap(5),
        base_url="https://llama.test/",
        poll_s=0,
        transport=_llamaparse_api(["PENDING", "RUNNING", "COMPLETED"], result, seen),
    )
    md = asyncio.run(reader.read_markdown(Image.new("RGB", (5, 5)), "my prompt"))
    assert md == "**1 Kg6** Ke8"
    upload = seen[0]
    assert upload.headers["authorization"] == "Bearer secret"
    body = upload.content.decode("latin-1")
    assert 'name="file"; filename="page.png"' in body
    config = json.loads(body.split('name="configuration"\r\n\r\n')[1].split("\r\n--")[0])
    assert config == {
        "tier": "agentic",
        "version": "latest",
        "agentic_options": {"custom_prompt": "my prompt"},
    }
    assert len(seen) == 6  # upload, 3 polls, result, delete
    assert seen[-1].method == "DELETE" and seen[-1].url.path == "/api/v2/parse/job-1"


def test_llamaparse_jobs_are_deleted_even_when_reading_fails() -> None:
    from app.providers.text_readers import LlamaParseReader

    seen: list[httpx.Request] = []
    reader = LlamaParseReader(
        "k",
        DailyCap(5),
        base_url="https://llama.test",
        poll_s=0,
        transport=_llamaparse_api(["FAILED"], {}, seen),
    )
    with pytest.raises(PipelineError):
        asyncio.run(reader.read_markdown(Image.new("RGB", (5, 5))))
    assert [r.method for r in seen][-1] == "DELETE"


def test_llamaparse_reader_failures() -> None:
    from app.providers.text_readers import LlamaParseReader

    img = Image.new("RGB", (5, 5))

    def reader(statuses: list[str], result: dict[str, Any], cap: int = 5) -> LlamaParseReader:
        return LlamaParseReader(
            "k",
            DailyCap(cap),
            base_url="https://llama.test",
            poll_s=0,
            transport=_llamaparse_api(statuses, result, []),
        )

    with pytest.raises(PipelineError) as e:
        asyncio.run(reader(["FAILED"], {}).read_markdown(img))
    assert e.value.code == "PROVIDER_ERROR"
    with pytest.raises(PipelineError) as e:
        asyncio.run(reader(["COMPLETED"], {"markdown": {"pages": []}}).read_markdown(img))
    assert e.value.code == "TEXT_UNREADABLE"
    # markdown_full as a fallback shape
    r = reader(["COMPLETED"], {"markdown_full": "text"})
    assert asyncio.run(r.read_markdown(img)) == "text"
    with pytest.raises(PipelineError) as e:
        asyncio.run(reader(["COMPLETED"], {}, cap=0).read_markdown(img))
    assert e.value.code == "RATE_LIMITED"

    unauthorized = LlamaParseReader(
        "bad",
        DailyCap(5),
        transport=httpx.MockTransport(lambda r: httpx.Response(401, json={"detail": "no"})),
    )
    with pytest.raises(PipelineError) as e:
        asyncio.run(unauthorized.read_markdown(img))
    assert e.value.code == "PROVIDER_ERROR"


def test_llamaparse_reader_times_out() -> None:
    from app.providers.text_readers import LlamaParseReader

    r = LlamaParseReader(
        "k",
        DailyCap(5),
        base_url="https://llama.test",
        timeout_s=0,
        poll_s=1,
        transport=_llamaparse_api(["RUNNING"] * 3, {}, []),
    )
    with pytest.raises(PipelineError) as e:
        asyncio.run(r.read_markdown(Image.new("RGB", (5, 5))))
    assert "timed out" in e.value.message


def test_build_readers_llamaparse() -> None:
    main, fallback = build_readers(
        Settings(text_reader="llamaparse", llama_cloud_api_key=SecretStr("k"), llm_fallback="none")
    )
    assert main.name == "llamaparse" and fallback is None
    main, fallback = build_readers(
        Settings(
            text_reader="llamaparse",
            llama_cloud_api_key=SecretStr("k"),
            gemini_api_key=SecretStr("g"),
        )
    )
    assert main.name == "llamaparse" and fallback is not None and fallback.name == "gemini"
    with pytest.raises(PipelineError):
        build_readers(Settings(text_reader="llamaparse", llama_cloud_api_key=None))


def test_build_readers_gemini_with_llamaparse_fallback() -> None:
    main, fallback = build_readers(
        Settings(
            text_reader="gemini",
            gemini_api_key=SecretStr("g"),
            llm_fallback="llamaparse",
            llama_cloud_api_key=SecretStr("k"),
            llamaparse_tier="cost_effective",
        )
    )
    assert main.name == "gemini" and fallback is not None and fallback.name == "llamaparse"
    with pytest.raises(PipelineError):
        build_readers(
            Settings(
                text_reader="gemini",
                gemini_api_key=SecretStr("g"),
                llm_fallback="llamaparse",
                llama_cloud_api_key=None,
            )
        )


def test_gemini_thinking_config_per_model() -> None:
    new = GeminiReader("key", "gemini-3.5-flash-lite", DailyCap(1), "minimal")
    cfg = new._thinking()
    assert cfg is not None and cfg.thinking_level == "MINIMAL"
    old = GeminiReader("key", "gemini-2.5-flash-lite", DailyCap(1), "minimal")
    cfg = old._thinking()
    assert cfg is not None and cfg.thinking_budget == 0 and cfg.thinking_level is None
    assert GeminiReader("key", "gemini-3.5-flash-lite", DailyCap(1), None)._thinking() is None


def test_reread_budget_counts_one_reading_per_lesson() -> None:
    from app.providers.budget import SupabaseRereadBudget

    seen: list[tuple[str, dict[str, Any]]] = []
    answers: list[tuple[int, Any]] = [
        (200, 9), (200, 8), (200, -1), (200, -4), (200, -5), (200, -2), (404, None),
    ]  # fmt: skip

    async def post(url: str, headers: dict[str, str], body: dict[str, Any]) -> tuple[int, Any]:
        seen.append((url, body))
        return answers.pop(0)

    budget = SupabaseRereadBudget("https://ref.supabase.co", "k", "tok", "l1", post=post)
    assert asyncio.run(budget.take("gemini")) is True
    assert asyncio.run(budget.take("llamaparse", new_page=False)) is True
    assert seen[0][0] == "https://ref.supabase.co/rest/v1/rpc/take_page_reread"
    assert seen[0][1]["p_lesson_id"] == "l1"
    # The pages of one reading share its run, and another reading has its own.
    assert seen[0][1]["p_run"] == seen[1][1]["p_run"]
    assert SupabaseRereadBudget("u", "k", "t", "l1").run != budget.run
    assert asyncio.run(budget.take("gemini")) is False
    # The last one: the migration isn't applied. Nothing is read uncounted.
    for code in ("REREAD_USED", "REREAD_USED", "NO_ACCESS", "PROVIDER_ERROR"):
        with pytest.raises(PipelineError) as e:
            asyncio.run(budget.take("gemini"))
        assert e.value.code == code
