"""GSTR-2A / 2B parser.

Accepts the official GSTN JSON download or an XLSX/CSV summary.
Emits a normalized list of invoices the backend persists into gst_invoices.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pandas as pd


def parse_gst_file(path: str, filename: str, kind: str = "gst_2a") -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext == ".json":
        return _from_json(path, kind)
    if ext in (".csv", ".xls", ".xlsx"):
        return _from_table(path, ext, kind)
    return {"summary": {"count": 0}, "invoices": [], "kind": kind}


def _from_json(path: str, kind: str) -> dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        raw = json.load(f)

    invoices: list[dict[str, Any]] = []
    # Walk the typical 2A/2B structure: data.b2b[].inv[]
    b2b = (raw.get("data", raw).get("b2b")) or raw.get("b2b") or []
    for supplier in b2b:
        gstin = supplier.get("ctin") or supplier.get("supplier_gstin")
        for inv in supplier.get("inv", []):
            taxable = sum(i.get("txval", 0) for i in inv.get("itms", []))
            igst = sum(i.get("iamt", 0) for i in inv.get("itms", []))
            cgst = sum(i.get("camt", 0) for i in inv.get("itms", []))
            sgst = sum(i.get("samt", 0) for i in inv.get("itms", []))
            cess = sum(i.get("csamt", 0) for i in inv.get("itms", []))
            total = float(inv.get("val", taxable + igst + cgst + sgst + cess))
            invoices.append({
                "party_gstin": gstin,
                "party_name": supplier.get("trdnm") or supplier.get("supplier_name"),
                "invoice_no": inv.get("inum"),
                "invoice_date": inv.get("idt"),
                "taxable_value": float(taxable),
                "igst": float(igst), "cgst": float(cgst),
                "sgst": float(sgst), "cess": float(cess),
                "total": total,
            })
    return {"summary": {"count": len(invoices)}, "invoices": invoices, "kind": kind}


def _from_table(path: str, ext: str, kind: str) -> dict[str, Any]:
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

    c_g = col("gstin", "supplier gstin", "ctin")
    c_inv = col("invoice no", "invoice number", "inum")
    c_dt = col("invoice date", "date")
    c_tv = col("taxable value", "taxable")
    c_ig = col("igst")
    c_cg = col("cgst")
    c_sg = col("sgst")
    c_total = col("invoice value", "total", "val")

    invoices: list[dict[str, Any]] = []
    for _, r in df.iterrows():
        if not (c_g and r[c_g]):
            continue
        invoices.append({
            "party_gstin": r[c_g],
            "party_name": None,
            "invoice_no": r[c_inv] if c_inv else None,
            "invoice_date": r[c_dt] if c_dt else None,
            "taxable_value": _f(r[c_tv]) if c_tv else 0,
            "igst": _f(r[c_ig]) if c_ig else 0,
            "cgst": _f(r[c_cg]) if c_cg else 0,
            "sgst": _f(r[c_sg]) if c_sg else 0,
            "cess": 0,
            "total": _f(r[c_total]) if c_total else 0,
        })
    return {"summary": {"count": len(invoices)}, "invoices": invoices, "kind": kind}


def _f(v: Any) -> float:
    try:
        return float(str(v).replace(",", "")) if v else 0.0
    except ValueError:
        return 0.0
