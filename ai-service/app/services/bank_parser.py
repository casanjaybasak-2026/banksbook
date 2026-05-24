"""Parse bank-statement uploads (PDF, XLSX/XLS/CSV, image).

Detection strategy:
  - .csv / .xls(x): pandas heuristic — find the column-row that contains
                    "Date" + "Description" + "Amount/Debit/Credit".
  - .pdf:           pdfplumber tables; if no tables, OCR + regex line scan.
  - image:          OCR + regex line scan.

Returned shape:
  { "summary": {"count": N, "total_debit": x, "total_credit": y},
    "transactions": [
        {"txn_date": "YYYY-MM-DD", "value_date": ..., "description": "...",
         "reference_no": "...", "debit": float, "credit": float, "balance": float?},
        ...
    ]
  }
"""
from __future__ import annotations

import logging
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd

from .ocr_engine import extract_text

log = logging.getLogger(__name__)

DATE_FORMATS = [
    "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y",
    "%Y-%m-%d", "%d %b %Y", "%d-%b-%Y", "%d-%b-%y", "%d/%b/%Y",
]

DATE_RE = re.compile(r"\b(\d{1,2}[-/ ](?:\d{1,2}|[A-Za-z]{3})[-/ ]\d{2,4})\b")
AMOUNT_RE = re.compile(r"[\-]?[\d,]+\.\d{2}")


def parse_bank_statement(path: str, filename: str) -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext in (".csv", ".xls", ".xlsx"):
        rows = _from_tabular(path, ext)
    else:
        rows = _from_text(path)

    total_debit = round(sum(r["debit"] for r in rows), 2)
    total_credit = round(sum(r["credit"] for r in rows), 2)
    return {
        "summary": {
            "count": len(rows),
            "total_debit": total_debit,
            "total_credit": total_credit,
        },
        "transactions": rows,
    }


# ---------- CSV / Excel ----------

_DATE_HEADERS = ("date", "txn date", "transaction date", "value date")
_DESC_HEADERS = ("description", "narration", "particulars", "details", "remarks")
_DEBIT_HEADERS = ("debit", "withdrawal", "withdrawal amount", "dr")
_CREDIT_HEADERS = ("credit", "deposit", "deposit amount", "cr")
_BALANCE_HEADERS = ("balance", "running balance", "closing balance")
_REF_HEADERS = ("ref", "reference", "ref no", "chq/ref", "chq no", "cheque no")


def _from_tabular(path: str, ext: str) -> list[dict[str, Any]]:
    if ext == ".csv":
        df = pd.read_csv(path, dtype=str, keep_default_na=False, on_bad_lines="skip")
    else:
        df = pd.read_excel(path, dtype=str, keep_default_na=False)

    # The header row is sometimes after a few title rows. Try to locate it
    # by scanning the first 30 rows for one with the canonical column names.
    df = _normalize_header(df)
    cols = {c.lower().strip(): c for c in df.columns}

    def first_col(headers: tuple[str, ...]) -> str | None:
        for h in headers:
            if h in cols:
                return cols[h]
        # tolerant fuzzy match
        for low, orig in cols.items():
            if any(h in low for h in headers):
                return orig
        return None

    c_date = first_col(_DATE_HEADERS)
    c_desc = first_col(_DESC_HEADERS)
    c_dr = first_col(_DEBIT_HEADERS)
    c_cr = first_col(_CREDIT_HEADERS)
    c_bal = first_col(_BALANCE_HEADERS)
    c_ref = first_col(_REF_HEADERS)
    if not (c_date and c_desc and (c_dr or c_cr)):
        log.warning("could not locate bank columns; df.columns=%s", df.columns.tolist())
        return []

    rows: list[dict[str, Any]] = []
    for _, r in df.iterrows():
        date = _parse_date(str(r[c_date]))
        if not date:
            continue
        debit = _to_amount(r[c_dr]) if c_dr else 0.0
        credit = _to_amount(r[c_cr]) if c_cr else 0.0
        if debit == 0.0 and credit == 0.0:
            continue
        rows.append({
            "txn_date": date,
            "value_date": None,
            "description": str(r[c_desc]).strip(),
            "reference_no": str(r[c_ref]).strip() if c_ref else None,
            "debit": debit,
            "credit": credit,
            "balance": _to_amount(r[c_bal]) if c_bal else None,
        })
    return rows


def _normalize_header(df: pd.DataFrame) -> pd.DataFrame:
    """If the first useful row is buried below title rows, promote it to header."""
    for i in range(min(30, len(df))):
        row = df.iloc[i].astype(str).str.lower().tolist()
        joined = " ".join(row)
        if any(h in joined for h in ("date",)) and any(h in joined for h in ("description", "narration", "particulars")):
            new_cols = [str(c).strip() for c in df.iloc[i].tolist()]
            df = df.iloc[i + 1:].reset_index(drop=True)
            df.columns = new_cols
            return df
    return df


# ---------- Plain-text PDF / OCR ----------

def _from_text(path: str) -> list[dict[str, Any]]:
    text = extract_text(path)
    if not text:
        return []

    rows: list[dict[str, Any]] = []
    # Heuristic line scan: lines containing a date and at least one amount.
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        date_m = DATE_RE.search(line)
        amounts = AMOUNT_RE.findall(line)
        if not date_m or not amounts:
            continue
        date = _parse_date(date_m.group(1))
        if not date:
            continue
        # Last amount = balance (if present), one before = txn amount.
        nums = [float(a.replace(",", "")) for a in amounts]
        balance = nums[-1] if len(nums) >= 2 else None
        amt = nums[-2] if len(nums) >= 2 else nums[-1]
        # Determine D/C: heuristic — explicit "Cr" / "Dr" tokens, else use sign.
        upper = line.upper()
        debit, credit = (0.0, 0.0)
        if " CR" in upper or "(CR)" in upper:
            credit = abs(amt)
        elif " DR" in upper or "(DR)" in upper:
            debit = abs(amt)
        elif amt < 0:
            debit = -amt
        else:
            # Without explicit sign, flag both with amt — books layer can split.
            debit = amt
        # Description = the line text minus matched amounts/date
        desc = AMOUNT_RE.sub("", line)
        desc = DATE_RE.sub("", desc).strip(" -|:")
        rows.append({
            "txn_date": date,
            "value_date": None,
            "description": desc[:512],
            "reference_no": None,
            "debit": round(debit, 2),
            "credit": round(credit, 2),
            "balance": round(balance, 2) if balance is not None else None,
        })
    return rows


# ---------- helpers ----------

def _parse_date(s: str) -> str | None:
    if not s:
        return None
    s = s.strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    # Try to normalise spaces
    s2 = re.sub(r"\s+", "-", s)
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(s2, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _to_amount(v: Any) -> float:
    if v is None:
        return 0.0
    s = str(v).strip().replace(",", "").replace("INR", "").replace("Rs.", "").strip()
    if not s or s.lower() in ("-", "nan", "none"):
        return 0.0
    try:
        return abs(float(s))
    except ValueError:
        return 0.0
