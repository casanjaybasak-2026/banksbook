"""Bulk ledger classification endpoint."""
from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from ..services.narration_analyzer import analyze
from ..services.ledger_classifier import classify_one

router = APIRouter()


class Item(BaseModel):
    id: str
    narration: str


class BulkRequest(BaseModel):
    company_id: str | None = None
    items: list[Item]


class BulkResultItem(BaseModel):
    id: str
    suggested_ledger: str | None
    party: str | None
    gstin: str | None
    pan: str | None
    upi: str | None
    confidence: float


class BulkResponse(BaseModel):
    results: list[BulkResultItem]


@router.post("/bulk", response_model=BulkResponse)
def classify_bulk(req: BulkRequest) -> BulkResponse:
    out: list[BulkResultItem] = []
    for it in req.items:
        info = analyze(it.narration)
        suggested, conf = classify_one(it.narration, info)
        out.append(
            BulkResultItem(
                id=it.id,
                suggested_ledger=suggested,
                party=info.get("party"),
                gstin=info.get("gstin"),
                pan=info.get("pan"),
                upi=info.get("upi"),
                confidence=conf,
            )
        )
    return BulkResponse(results=out)
