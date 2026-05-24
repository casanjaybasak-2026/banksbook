"""Ledger classifier.

Maps a narration → suggested ledger NAME (the backend resolves the name to an
actual ledger_id via fuzzy match, falling back to Suspense A/c).

Layered approach:
  1. Direct category → canonical ledger name table.
  2. Fuzzy match against company-specific ledger memory (passed in by the
     backend via /classify/bulk if needed; not implemented here for simplicity).
  3. Optional LLM fallback.
"""
from __future__ import annotations

import logging
import os
from typing import Any

from .narration_analyzer import analyze
from .llm_client import quick_classify

log = logging.getLogger(__name__)

CATEGORY_TO_LEDGER: dict[str, tuple[str, float]] = {
    "salary":          ("Salaries A/c",            92.0),
    "rent":            ("Rent A/c",                92.0),
    "loan_emi":        ("Term Loan A/c",           88.0),
    "interest":        ("Interest on Loan",        85.0),
    "gst":             ("Output GST Payable",      75.0),
    "tds":             ("TDS Payable",             80.0),
    "cash_deposit":    ("Cash in Hand",            90.0),
    "cash_withdrawal": ("Cash in Hand",            90.0),
    "purchase":        ("Purchases - Local",       70.0),
    "sales":           ("Sales - Local",           70.0),
    "bank_charges":    ("Bank Charges",            85.0),
    "upi":             ("Suspense A/c",            45.0),
    "neft":            ("Suspense A/c",            40.0),
    "rtgs":            ("Suspense A/c",            40.0),
    "imps":            ("Suspense A/c",            40.0),
}


def classify_one(narration: str, info: dict[str, Any] | None = None) -> tuple[str | None, float]:
    """Return (ledger_name, confidence_0_to_100)."""
    info = info if info is not None else analyze(narration)
    cat = info.get("category")
    if cat and cat in CATEGORY_TO_LEDGER:
        name, conf = CATEGORY_TO_LEDGER[cat]
        return name, conf

    if os.environ.get("LLM_PROVIDER", "ollama") != "none":
        try:
            name, conf = quick_classify(narration)
            if name:
                return name, conf
        except Exception as e:  # noqa: BLE001
            log.warning("LLM classify failed: %s", e)

    # Default: send to suspense at low confidence.
    return "Suspense A/c", 30.0
