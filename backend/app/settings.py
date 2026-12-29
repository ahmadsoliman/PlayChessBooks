# SPDX-License-Identifier: GPL-3.0-or-later
"""Runtime configuration, read from environment variables (see PRD §7.4)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # The chessimg2pos board model (MIT), fetched by scripts/fetch_models.py. Another reader
    # plugs in behind BoardReader (pipeline/board.py).
    board_model_path: str = "models/chessimg2pos-board.onnx"
    text_reader: Literal["local_ocr", "gemini", "llamaparse", "google"] = "local_ocr"
    text_reader_model: str = "lightonocr-2-1b"
    ocr_url: str = "http://localhost:8080"
    # A full page takes the local OCR model about 50 s on a laptop CPU (measured 2026-12-10).
    ocr_timeout_s: float = 150
    gemini_daily_cap: int = 2000  # Gemini calls per day for the whole instance
    # Paid reads (Gemini and LlamaParse together) per client per day, when counted in memory.
    # With accounts the limits live in the database instead (PAID_READ_BUDGET, below).
    gemini_daily_cap_per_ip: int = 100
    # database: count paid reads per account in Supabase (`take_paid_read`), so the limits
    # survive restarts; the limits themselves are in the table private.limits. memory: count
    # in this process (GEMINI_DAILY_CAP_PER_IP), as without accounts.
    paid_read_budget: Literal["database", "memory"] = "database"
    llm_fallback: Literal["gemini", "llamaparse", "none"] = "gemini"
    # With a fallback reader, read every page with it too and take its moves where the two
    # readings differ and the page still reads as well: LlamaParse gets the bold (main line)
    # right, Gemini the pieces. About $0.001 a page more with Gemini 3.1 Flash-Lite.
    text_cross_check: bool = True
    gemini_api_key: SecretStr | None = None
    # The cheapest Flash-Lite open to new keys, and the most accurate on our test pages
    # (2026-12-12: 99.8% of moves, about $1 per 1,000 pages). Google shuts it down on
    # 2027-05-07; then use gemini-3.5-flash-lite (about $1.50 per 1,000 pages).
    gemini_model: str = "gemini-3.1-flash-lite"
    # Thinking tokens are billed as output. "none" leaves it to the model's default.
    gemini_thinking_level: Literal["minimal", "low", "medium", "high", "none"] = "minimal"
    # Ask Gemini for JSON: the page text plus the game's moves and the move before the diagram
    # (prompts.READ_PAGE), used only where they check out. false: the page text alone.
    gemini_structured: bool = True
    # LlamaParse (LlamaIndex Cloud) as the text reader: TEXT_READER=llamaparse. The key goes in
    # LLAMA_CLOUD_API_KEY (a secret, never committed). EU accounts use
    # https://api.cloud.eu.llamaindex.ai. Tiers cost 1 (fast), 3 (cost_effective), 10 (agentic)
    # or 25 (agentic_plus) credits a page; only the agentic tiers follow our transcription prompt.
    llama_cloud_api_key: SecretStr | None = None
    llamaparse_base_url: str = "https://api.cloud.llamaindex.ai"
    llamaparse_tier: Literal["cost_effective", "agentic", "agentic_plus"] = "agentic"
    llamaparse_version: str = "latest"
    llamaparse_timeout_s: float = 120
    llamaparse_daily_cap: int = 500  # LlamaParse pages per day for the whole instance
    # Google Cloud OCR as the text reader: TEXT_READER=google (app/providers/google_ocr.py).
    # docai = Document AI Enterprise OCR with bold detection ($7.50 per 1,000 pages);
    # vision = Cloud Vision document text detection, no bold ($1.50 per 1,000 pages).
    # Signs in with Application Default Credentials (the Cloud Run service account).
    google_ocr_mode: Literal["docai", "vision"] = "docai"
    google_ocr_project: str = ""  # the Google Cloud project id (Document AI)
    google_ocr_location: Literal["eu", "us"] = "eu"
    google_ocr_processor: str = ""  # the Document AI OCR processor's id
    google_ocr_timeout_s: float = 60
    google_ocr_daily_cap: int = 2000  # Google OCR pages per day for this server process
    max_upload_mb: int = Field(default=10, ge=1, le=50)
    rate_limit_per_ip: str = "20/hour"  # lessons read (POST /extract)
    # Reading only the board for the review step (POST /board). Its own bucket, so a lesson
    # costs one token of RATE_LIMIT_PER_IP, not two.
    board_rate_limit_per_ip: str = "60/hour"
    regions_rate_limit_per_ip: str = "600/hour"  # finding lessons on PDF pages (PRD §24.3)
    tmp_dir: str = "/tmp/playchessbooks"
    job_timeout_s: float = 240
    trust_proxy_headers: bool = False
    cors_origins: list[str] = ["http://localhost:5173"]
    # Also allow origins matching this regex, e.g. Cloudflare Pages preview deployments:
    # ^https://([a-z0-9-]+\.)?playchessbooks\.pages\.dev$
    cors_origin_regex: str | None = None
    # GET /api/v1/metrics needs `Authorization: Bearer <token>`; unset = no metrics endpoint.
    metrics_token: SecretStr | None = None
    # Hand the app's log lines to the Worker in front at POST /internal/logs (app/logbuffer.py).
    # Only for Cloudflare (api/), whose Worker passes on nothing outside /api/v1. Anywhere else
    # the path would be open to everyone.
    log_drain: bool = False
    # Load the board model right after the start, not at the first board. For hosts that stop the
    # server when nobody uses it and start it before it is needed (api/).
    preload_board_model: bool = False
    # The AI coach (docs/ai-coach.md): explains moves and positions with Gemini, from facts
    # the app computed; no free-text chat. Off until COACH_ENABLED=true; needs GEMINI_API_KEY
    # (paid tier).
    coach_enabled: bool = False
    # Its own setting, so the coach can switch models without touching the text reader.
    coach_model: str = "gemini-3.1-flash-lite"
    coach_temperature: float = Field(default=0.2, ge=0, le=1)
    coach_max_output_tokens: int = Field(default=600, ge=100, le=4000)
    coach_rate_limit: str = "6/minute"  # per account, against scripted loops
    # Questions per client per day when counted in memory (no Supabase). With accounts the
    # limits are in private.limits (coach_per_user_per_day, coach_per_day).
    coach_daily_cap_per_user: int = 40
    # Supabase Auth (accounts). Every endpoint that reads pages needs a signed-in user's token.
    # SUPABASE_URL is the project URL (https://<ref>.supabase.co); the publishable key is the
    # public one (sb_publishable_...), never the secret/service-role key.
    supabase_url: str | None = None
    supabase_publishable_key: str | None = None
    # Only for local development and tests without a Supabase project: AUTH_REQUIRED=false lets
    # anyone use the API. Leave it on (the default) anywhere reachable from the internet.
    auth_required: bool = True
    # Paddle (docs/billing.md): the server-side API key, for cancelling a subscription and
    # opening Paddle's customer portal. Without it /billing answers 503. PADDLE_ENV picks
    # Paddle's sandbox or the live API; the key must belong to the same one.
    paddle_api_key: SecretStr | None = None
    paddle_env: Literal["sandbox", "production"] = "sandbox"


@lru_cache
def get_settings() -> Settings:
    return Settings()
