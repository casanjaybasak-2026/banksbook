"""File-parsing endpoints. Each endpoint accepts multipart `file` and returns
structured JSON the backend can persist."""
from __future__ import annotations

import logging
import os
import tempfile
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from ..services.ocr_engine import extract_text
from ..services.bank_parser import parse_bank_statement
from ..services.invoice_parser import parse_invoice
from ..services.gst_parser import parse_gst_file
from ..services.tds_parser import parse_tds_file

log = logging.getLogger(__name__)
router = APIRouter()


def _save(upload: UploadFile) -> str:
    suffix = os.path.splitext(upload.filename or "")[1] or ".bin"
    fd, path = tempfile.mkstemp(suffix=suffix)
    with os.fdopen(fd, "wb") as f:
        f.write(upload.file.read())
    return path


@router.post("/bank-statement")
async def bank_statement(file: UploadFile = File(...), kind: str = Form("bank_statement")) -> dict[str, Any]:
    path = _save(file)
    try:
        result = parse_bank_statement(path, file.filename or "")
        return result
    except Exception as e:  # noqa: BLE001
        log.exception("bank-statement parse failed")
        raise HTTPException(status_code=400, detail=f"parse failed: {e}") from e
    finally:
        os.unlink(path)


@router.post("/invoice")
async def invoice(file: UploadFile = File(...), kind: str = Form("invoice")) -> dict[str, Any]:
    path = _save(file)
    try:
        return parse_invoice(path, file.filename or "")
    finally:
        os.unlink(path)


@router.post("/gst")
async def gst(file: UploadFile = File(...), kind: str = Form("gst_2a")) -> dict[str, Any]:
    path = _save(file)
    try:
        return parse_gst_file(path, file.filename or "", kind=kind)
    finally:
        os.unlink(path)


@router.post("/tds")
async def tds(file: UploadFile = File(...), kind: str = Form("tds")) -> dict[str, Any]:
    path = _save(file)
    try:
        return parse_tds_file(path, file.filename or "")
    finally:
        os.unlink(path)


@router.post("/generic")
async def generic(file: UploadFile = File(...), kind: str = Form("other")) -> dict[str, Any]:
    """Fallback — return extracted text only."""
    path = _save(file)
    try:
        text = extract_text(path)
        return {"text": text, "summary": {"chars": len(text)}}
    finally:
        os.unlink(path)
