# SPDX-License-Identifier: GPL-3.0-or-later
"""HTTP routes. The extract endpoints arrive in milestone M5."""

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


class Health(BaseModel):
    status: str
    version: str


@router.get("/health")
def health() -> Health:
    return Health(status="ok", version="0.1.0")


@router.get("/styles")
def styles() -> list[str]:
    return ["figurine-wb"]
