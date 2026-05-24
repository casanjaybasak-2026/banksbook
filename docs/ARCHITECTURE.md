# BanksBook — Architecture

## Component overview

```
┌─────────────────┐    HTTPS/JWT    ┌──────────────────────┐    SQL    ┌──────────────┐
│  Next.js (UI)   │ ──────────────▶ │   Express API (Node) │ ────────▶ │ PostgreSQL   │
│  Tailwind + Sh. │                 │   Auth · Reports     │           │ Schedule III │
└─────────────────┘                 │   Vouchers · Exports │           └──────┬───────┘
                                    └──────────┬───────────┘                  │
                                               │ HTTP                         │
                                               ▼                              │
                                    ┌──────────────────────┐                  │
                                    │  Python FastAPI      │                  │
                                    │  AI Microservice     │                  │
                                    │  OCR · NLP · LLM     │                  │
                                    └──────────┬───────────┘                  │
                                               │                              │
                              ┌────────────────┼─────────────────┐            │
                              ▼                ▼                 ▼            │
                       ┌────────────┐  ┌─────────────┐    ┌─────────────┐     │
                       │ Tesseract  │  │ pdfplumber  │    │ Ollama /    │     │
                       │ poppler    │  │ python-docx │    │ DeepSeek    │     │
                       └────────────┘  └─────────────┘    └─────────────┘     │
                                                                              │
                                                          ┌───────────────────▼──┐
                                                          │ Redis (cache + queue)│
                                                          └──────────────────────┘
```

## Request flow — uploading a bank statement

1. **UI** drag-drops a PDF/XLSX/CSV → `POST /api/uploads` (multipart) with `kind=bank_statement`.
2. **Backend** stores the file in `${UPLOAD_DIR}` and computes SHA-256 for duplicate detection.
3. Backend forwards the file to **AI service** `POST /parse/bank-statement`.
4. AI service:
   - Detects format → CSV/XLSX path or PDF/image path (OCR fallback).
   - Returns a normalized `transactions[]` JSON.
5. Backend persists rows in `bank_transactions` and runs **ledger mapping**:
   - Local rules (`mapping_rules`) first — fast, deterministic, audit-friendly.
   - Falls back to `POST /classify/bulk` on the AI service for low-confidence rows.
   - Rows below the suspense threshold (default 60%) are flagged `is_suspense=TRUE`.
6. UI polls `GET /api/uploads/:id` until `status=parsed`, then shows the rows in **Bank Txns**.
7. User clicks **Post** → backend creates a balanced 2-line voucher (Bank Dr/Cr + selected ledger).
8. User clicks **Teach** → backend writes a `mapping_rules` row + `ai_training_samples` so future
   uploads classify the same narration without LLM calls.

## Idempotency & duplicates

- Every upload gets a SHA-256; the unique `(company_id, sha256)` index prevents double-parse.
- Bank transactions are persisted with `(txn_date, description, debit, credit)` — apps can layer
  an additional natural key index for stricter dedup.

## Reports

`backend/src/services/reportEngine.ts` is the single source of truth. It computes:

- **Trial Balance** — opening balances + voucher lines, per ledger, netted to D/C.
- **Profit & Loss** — Schedule III buckets (`PL_REV`, `PL_OI`, `PL_DE`, `PL_IE`, `PL_FC`, `PL_DEP`).
- **Balance Sheet** — Schedule III buckets (`BS_EQUITY`, `BS_NCL`, `BS_CL`, `BS_NCA`, `BS_CA`).
  P&L surplus is folded into Reserves & Surplus.
- **Cash Flow** — indirect method, simplified.
- **Fund Flow** — sources vs applications, derived from Cash Flow.

For lakhs of transactions, the SQL is straightforward to convert into materialised
views (`mv_ledger_balances`) refreshed nightly + incremental updates on voucher commit.

## Security

- JWT (HS256) issued at login; secret in `JWT_SECRET`.
- Bcrypt password hashes (rounds: 10, configurable).
- Multi-tenant isolation: every authoritative query includes `company_id` from
  `X-Company-Id` header (validated against the user's `user_company_roles`).
- Audit log: `audit_logs` row written on every state change (login, upload,
  voucher create, ledger create, mapping teach, reconciliation run).
- Helmet + CORS configured per environment.
- 2FA: `users.totp_secret` column is in place; UI flow is the planned extension.

## Performance

- Postgres indexes on hot paths (`vouchers(company_id, voucher_date)`,
  `bank_transactions(company_id, txn_date)`, trigram index on description).
- Connection pool (default 20).
- Redis for caching dashboard KPIs (extension point) and BullMQ job queues for OCR.
- The AI service is stateless and horizontally scalable.

## Extension points

| Need                | File                                                 |
|---------------------|------------------------------------------------------|
| New voucher type    | `db/seed.sql` + `voucher_types`                      |
| New report          | `backend/src/services/reportEngine.ts`               |
| New AI parser       | `ai-service/app/services/<thing>_parser.py`          |
| New mapping rule    | UI → /teach endpoint, persists to `mapping_rules`    |
| WhatsApp / Email    | `backend/src/services/integrations/` (TODO stub)     |
| 2FA UI              | extend `routes/auth.ts` — TOTP verify endpoint       |
