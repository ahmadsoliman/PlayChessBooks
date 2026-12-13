# SPDX-License-Identifier: GPL-3.0-or-later
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY app ./app
COPY scripts ./scripts
# The ChessQ board model (PolyForm Noncommercial 1.0.0) is not part of this GPL repository.
# By default it is downloaded at deploy time (python -m scripts.fetch_models) into /app/models,
# mounted as a volume (docker-compose). FETCH_CHESSQ=1 downloads it into the image instead, for
# hosts without volumes such as Cloud Run (deploy/cloudbuild.yaml). Keep such an image in a
# private registry: the model's license does not allow redistributing it commercially.
ARG FETCH_CHESSQ=0
ARG CHESSQ_MODEL_SHA256=""
RUN mkdir -p /app/models && if [ "$FETCH_CHESSQ" = "1" ]; then \
      CHESSQ_MODEL_SHA256="$CHESSQ_MODEL_SHA256" uv run --no-dev python -m scripts.fetch_models; \
    fi
# Run as an unprivileged user: the app only reads /app and writes uploads under TMP_DIR (/tmp).
RUN useradd --system --uid 10001 --no-create-home --home-dir /nonexistent app
USER app
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000
# PORT is set by Cloud Run (8080); 8000 elsewhere. The venv's uvicorn directly: `uv run`
# would want to write a cache, and nothing here needs to change at runtime.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
