"""Invoice OCR & extraction (skeleton).

Returns header fields (vendor, invoice no, date, total, GST split) plus
line items if a clear table is detected. For non-table PDFs we still
emit reliable header fields by regex.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from .narration_analyzer import GSTIN_RE, PAN_RE
from .ocr_engine import extract_text

INVOICE_NO_RE = re.compile(r"(?:invoice|inv|bill)\s*(?:no\.?|#)?\s*[:\-]?\s*([A-Z0-9\-/]{3,30})", re.I)
DATE_RE = re.compile(r"\b(\d{1,2}[-/ ](?:\d{1,2}|[A-Za-z]{3})[-/ ]\d{2,4})\b")
TOTAL_RE = re.compile(r"(?:grand\s*total|total\s*amount|amount\s*payable)\s*[:\-]?\s*(?:rs\.?|inr)?\s*([\d,]+\.?\d{0,2})", re.I)
TAX_RE = re.compile(r"(IGST|CGST|SGST|CESS)[^0-9]{0,30}([\d,]+\.\d{2})", re.I)


def parse_invoice(path: str, filename: str) -> dict[str, Any]:
    text = extract_text(path)
    out: dict[str, Any] = {
        "summary": {"chars": len(text)},
        "header": {},
        "taxes": {},
        "line_items": [],
        "raw_text_preview": text[:500],
    }
    if not text:
        return out

    if m := INVOICE_NO_RE.search(text):
        out["header"]["invoice_no"] = m.group(1).strip()
    if m := DATE_RE.search(text):
        out["header"]["invoice_date"] = m.group(1)
    if m := GSTIN_RE.search(text):
        out["header"]["party_gstin"] = m.group(1)
    if m := PAN_RE.search(text):
        out["header"]["party_pan"] = m.group(1)
    if m := TOTAL_RE.search(text):
        try:
            out["header"]["total"] = float(m.group(1).replace(",", ""))
        except ValueError:
            pass

    for m in TAX_RE.finditer(text):
        try:
            out["taxes"][m.group(1).upper()] = float(m.group(2).replace(",", ""))
        except ValueError:
            continue

    return out
