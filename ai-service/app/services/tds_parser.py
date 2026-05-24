"""26AS / TDS file parser. Accepts the TRACES TXT / PDF or a CSV/XLSX export."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import pandas as pd

from .narration_analyzer import PAN_RE
from .ocr_engine import extract_text


def parse_tds_file(path: str, filename: str) -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext in (".csv", ".xls", ".xlsx"):
        return _from_table(path, ext)
    return _from_text(path)


def _from_table(path: str, ext: str) -> dict[str, Any]:
    if ext == ".csv":
        df = pd.read_csv(path, dtype=str, keep_default_na=False)
    else:
        df = pd.read_excel(path, dtype=str, keep_default_na=False)
    cols = {c.lower().strip(): c for c in df.columns}

    def col(*names: str) -> str | None:
        for n in names:
            if n in cols:
                return cols[n]
        for low, orig in cols.items():
            if any(n in low for n in names):
                return orig
        return None

    c_pan = col("pan", "deductee pan")
    c_name = col("name", "deductee name")
    c_section = col("section")
    c_paid = col("amount paid", "paid amount", "amount credited")
    c_tds = col("tds amount", "tax deducted")
    c_challan = col("challan", "challan no")
    entries: list[dict[str, Any]] = []
    for _, r in df.iterrows():
        if not (c_pan and r[c_pan]):
            continue
        entries.append({
            "deductee_pan": r[c_pan],
            "deductee_name": r[c_name] if c_name else None,
            "section": r[c_section] if c_section else "194",
            "amount_paid": _f(r[c_paid]) if c_paid else 0,
            "tds_amount": _f(r[c_tds]) if c_tds else 0,
            "challan_no": r[c_challan] if c_challan else None,
        })
    return {"summary": {"count": len(entries)}, "entries": entries}


def _from_text(path: str) -> dict[str, Any]:
    text = extract_text(path)
    entries = []
    for line in text.splitlines():
        if m := PAN_RE.search(line):
            entries.append({
                "deductee_pan": m.group(1),
                "deductee_name": None,
                "section": None,
                "amount_paid": 0,
                "tds_amount": 0,
                "challan_no": None,
                "raw_line": line.strip()[:512],
            })
    return {"summary": {"count": len(entries)}, "entries": entries}


def _f(v: Any) -> float:
    try:
        return float(str(v).replace(",", "")) if v else 0.0
    except ValueError:
        return 0.0
