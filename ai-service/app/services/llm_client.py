"""LLM client wrapper. Supports Ollama (local) and DeepSeek (API).

Set LLM_PROVIDER=ollama|deepseek|none in env. When provider is "none" the
caller falls back to deterministic rules.
"""
from __future__ import annotations

import json
import logging
import os
from typing import Any

import httpx

log = logging.getLogger(__name__)

PROVIDER = os.environ.get("LLM_PROVIDER", "ollama").lower()
OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "http://host.docker.internal:11434")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "llama3.1")
DEEPSEEK_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
DEEPSEEK_MODEL = os.environ.get("DEEPSEEK_MODEL", "deepseek-chat")
TIMEOUT = float(os.environ.get("LLM_TIMEOUT_SECS", "20"))


def chat(messages: list[dict[str, str]]) -> tuple[str, str]:
    """Generic chat. Returns (reply_text, provider_used)."""
    if PROVIDER == "ollama":
        return _ollama_chat(messages), "ollama"
    if PROVIDER == "deepseek" and DEEPSEEK_KEY:
        return _deepseek_chat(messages), "deepseek"
    # Fallback offline canned reply
    last = messages[-1]["content"] if messages else ""
    return f"(LLM offline) I would normally help with: {last[:200]}", "offline"


def quick_classify(narration: str) -> tuple[str | None, float]:
    """Ask the LLM to pick a ledger name from a fixed list.
    Returns (ledger_name | None, confidence)."""
    prompt = (
        "Classify this Indian bank-statement narration into ONE accounting ledger. "
        "Return ONLY a compact JSON object: {\"ledger\": \"...\", \"confidence\": 0-100}.\n"
        "Choose ledger from this list (pick closest):\n"
        "- Salaries A/c\n- Rent A/c\n- Term Loan A/c\n- Interest on Loan\n"
        "- Output GST Payable\n- Input GST Receivable\n- TDS Payable\n"
        "- Cash in Hand\n- Sales - Local\n- Purchases - Local\n"
        "- Bank Charges\n- Suspense A/c\n\n"
        f"Narration: {narration!r}"
    )
    text, _ = chat([{"role": "user", "content": prompt}])
    try:
        # extract first {...} block
        s = text.find("{")
        e = text.rfind("}")
        if s == -1 or e == -1:
            return None, 0.0
        obj = json.loads(text[s : e + 1])
        return obj.get("ledger"), float(obj.get("confidence", 50))
    except Exception:  # noqa: BLE001
        return None, 0.0


def _ollama_chat(messages: list[dict[str, str]]) -> str:
    try:
        r = httpx.post(
            f"{OLLAMA_HOST}/api/chat",
            json={"model": OLLAMA_MODEL, "messages": messages, "stream": False},
            timeout=TIMEOUT,
        )
        r.raise_for_status()
        data: dict[str, Any] = r.json()
        return (data.get("message") or {}).get("content", "").strip() or "(empty)"
    except Exception as e:  # noqa: BLE001
        log.warning("ollama call failed: %s", e)
        return f"(ollama unavailable: {e})"


def _deepseek_chat(messages: list[dict[str, str]]) -> str:
    try:
        r = httpx.post(
            "https://api.deepseek.com/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {DEEPSEEK_KEY}",
                "Content-Type": "application/json",
            },
            json={"model": DEEPSEEK_MODEL, "messages": messages},
            timeout=TIMEOUT,
        )
        r.raise_for_status()
        data = r.json()
        return data["choices"][0]["message"]["content"].strip()
    except Exception as e:  # noqa: BLE001
        log.warning("deepseek call failed: %s", e)
        return f"(deepseek unavailable: {e})"
