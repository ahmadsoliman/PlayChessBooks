# SPDX-License-Identifier: GPL-3.0-or-later
.PHONY: schema check dev

# Regenerate everything derived from the Pydantic lesson schema.
schema:
	cd backend && uv run python -m scripts.export_schema && uv run python -m scripts.make_fixtures
	cd frontend && npm run gen:types && npx prettier --write src/types/lesson.ts

check:
	cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy app && uv run pytest -q
	cd frontend && npm run lint && npm run format:check && npm run typecheck && npm test
	python3 scripts/check_spdx.py

dev:
	docker compose up --build
