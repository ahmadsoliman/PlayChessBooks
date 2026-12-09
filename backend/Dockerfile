# SPDX-License-Identifier: GPL-3.0-or-later
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY app ./app
COPY scripts ./scripts
# The ChessQ model is downloaded at deploy time (python -m scripts.fetch_models) into
# /app/models, mounted as a volume; it is not part of the image (non-commercial license).
RUN mkdir -p /app/models
EXPOSE 8000
CMD ["uv", "run", "--no-dev", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
