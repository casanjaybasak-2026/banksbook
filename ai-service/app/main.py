"""BanksBook — AI microservice (FastAPI).

Endpoints:
  POST /parse/bank-statement   multipart upload → list of transactions
  POST /parse/invoice          multipart upload → invoice header + line items
  POST /parse/gst              multipart upload → GST invoices (2A/2B JSON or XLSX)
  POST /parse/tds              multipart upload → TDS entries
  POST /parse/generic          multipart upload → raw text dump
  POST /classify/bulk          {items: [{id, narration}]} → ledger suggestions
  POST /chat                   {messages: [...]} → AI assistant reply (Ollama/DeepSeek)
  GET  /health
"""
from __future__ import annotations

import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routers import classify, parse, chat

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

app = FastAPI(title="BanksBook AI Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "banksbook-ai"}


app.include_router(parse.router, prefix="/parse", tags=["parse"])
app.include_router(classify.router, prefix="/classify", tags=["classify"])
app.include_router(chat.router, prefix="/chat", tags=["chat"])
