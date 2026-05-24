"""OCR + text extraction.

Strategy:
  * For PDFs: try `pdfplumber` first (fast, exact for text-based PDFs).
    If text density is low, fall back to Tesseract on rendered pages.
  * For images: Tesseract directly.
  * For DOCX: python-docx.
  * For Excel/CSV: pandas (handled by the bank/gst parsers, not here).
"""
from __future__ import annotations

import logging
import os
import subprocess
import tempfile
from pathlib import Path

log = logging.getLogger(__name__)


def extract_text(path: str) -> str:
    """Best-effort text extraction. Returns '' on failure."""
    ext = Path(path).suffix.lower()
    try:
        if ext == ".pdf":
            return _extract_pdf(path)
        if ext in (".png", ".jpg", ".jpeg", ".webp", ".tiff", ".tif", ".bmp"):
            return _ocr_image(path)
        if ext == ".docx":
            return _extract_docx(path)
        if ext == ".txt":
            return Path(path).read_text(encoding="utf-8", errors="ignore")
    except Exception as e:  # noqa: BLE001
        log.warning("extract_text failed for %s: %s", path, e)
    return ""


def _extract_pdf(path: str) -> str:
    import pdfplumber

    text_parts: list[str] = []
    needs_ocr = False
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            t = (page.extract_text() or "").strip()
            text_parts.append(t)
        joined = "\n".join(text_parts).strip()
        # Heuristic: if average chars per page < 40, treat as scanned.
        if joined and (len(joined) / max(len(pdf.pages), 1)) >= 40:
            return joined
        needs_ocr = True

    if needs_ocr:
        return _ocr_pdf(path)
    return ""


def _ocr_pdf(path: str) -> str:
    """Render PDF pages to PNG via pdftoppm (poppler) then OCR."""
    out_parts: list[str] = []
    with tempfile.TemporaryDirectory() as td:
        prefix = os.path.join(td, "page")
        # pdftoppm -png -r 200 path prefix → page-1.png, page-2.png, ...
        try:
            subprocess.run(
                ["pdftoppm", "-png", "-r", "200", path, prefix],
                check=True, capture_output=True, timeout=120,
            )
        except Exception as e:  # noqa: BLE001
            log.warning("pdftoppm failed: %s", e)
            return ""
        for img in sorted(Path(td).glob("page-*.png")):
            out_parts.append(_ocr_image(str(img)))
    return "\n".join(out_parts)


def _ocr_image(path: str) -> str:
    import pytesseract
    from PIL import Image

    lang = os.environ.get("TESSERACT_LANG", "eng")
    return pytesseract.image_to_string(Image.open(path), lang=lang)


def _extract_docx(path: str) -> str:
    from docx import Document

    doc = Document(path)
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            parts.append(" | ".join(cell.text for cell in row.cells))
    return "\n".join(parts)
