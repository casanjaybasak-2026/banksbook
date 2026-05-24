"""Bank-narration NLP analyzer.

Pure-Python regex + heuristics; deterministic and audit-friendly.
For ambiguous cases the caller can escalate to the LLM.
"""
from __future__ import annotations

import re
from typing import Any

# Indian PAN: 5 letters, 4 digits, 1 letter
PAN_RE = re.compile(r"\b([A-Z]{5}[0-9]{4}[A-Z])\b")
# Indian GSTIN: 15 chars — 2 digit state code + 10 char PAN + 1 + Z + 1
GSTIN_RE = re.compile(r"\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][Z][0-9A-Z])\b")
# UPI handles like name@upi, name@okicici, paytmqr@paytm, etc.
UPI_RE = re.compile(r"\b([a-zA-Z0-9._-]{2,64})@([a-zA-Z]{2,16})\b")
# IFSC: 4 letters + 0 + 6 alnum
IFSC_RE = re.compile(r"\b([A-Z]{4}0[A-Z0-9]{6})\b")
# Trailing digits often indicate a reference/UTR number
UTR_RE = re.compile(r"\b(\d{10,22})\b")

CATEGORY_HINTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"SAL(ARY)?\s*CR", re.I), "salary"),
    (re.compile(r"\bSALARY\b", re.I), "salary"),
    (re.compile(r"\bWAGES\b", re.I), "salary"),
    (re.compile(r"\bRENT\b", re.I), "rent"),
    (re.compile(r"\bEMI\b|LOAN\s*EMI", re.I), "loan_emi"),
    (re.compile(r"\bINTEREST\b|INT\s*PAID|INT\s*EARNED", re.I), "interest"),
    (re.compile(r"\bGST\b|CGST|SGST|IGST", re.I), "gst"),
    (re.compile(r"\bTDS\b|26AS", re.I), "tds"),
    (re.compile(r"\bUPI\b", re.I), "upi"),
    (re.compile(r"\bNEFT\b", re.I), "neft"),
    (re.compile(r"\bRTGS\b", re.I), "rtgs"),
    (re.compile(r"\bIMPS\b", re.I), "imps"),
    (re.compile(r"CASH\s*DEP|CASH\s*DEPOSIT", re.I), "cash_deposit"),
    (re.compile(r"CASH\s*WD|CASH\s*WITHDRAWAL|ATM", re.I), "cash_withdrawal"),
    (re.compile(r"\bPURCHASE\b|\bPUR\b", re.I), "purchase"),
    (re.compile(r"\bSALE\b|\bSALES\b", re.I), "sales"),
    (re.compile(r"BANK\s*CHARGES|SERVICE\s*CHG", re.I), "bank_charges"),
]


def analyze(narration: str) -> dict[str, Any]:
    """Return a structured dict with detected fields."""
    if not narration:
        return {}

    txt = narration.upper().strip()
    out: dict[str, Any] = {"raw": narration, "normalized": txt}

    if m := PAN_RE.search(txt):
        out["pan"] = m.group(1)
    if m := GSTIN_RE.search(txt):
        out["gstin"] = m.group(1)
    if m := IFSC_RE.search(txt):
        out["ifsc"] = m.group(1)
    if m := UPI_RE.search(narration):
        out["upi"] = f"{m.group(1)}@{m.group(2)}"

    # Category detection (first match wins — list is ordered by precedence)
    for pat, cat in CATEGORY_HINTS:
        if pat.search(narration):
            out["category"] = cat
            break

    # Extract a likely party name: split on common separators and pick the
    # longest alpha-heavy token that isn't a known keyword.
    tokens = re.split(r"[\/\|\-:\*]+", narration)
    party_candidates = []
    for tok in tokens:
        clean = tok.strip()
        if not clean:
            continue
        letters = sum(c.isalpha() for c in clean)
        if letters >= 4 and not any(
            kw in clean.upper() for kw in
            ("UPI", "NEFT", "RTGS", "IMPS", "CHQ", "CHEQUE", "BR-", "TXN")
        ):
            party_candidates.append((letters, clean))
    if party_candidates:
        party_candidates.sort(reverse=True)
        out["party"] = party_candidates[0][1][:64]

    if m := UTR_RE.search(narration):
        out["utr"] = m.group(1)

    return out
