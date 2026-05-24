# BanksBook — AI Accounting Automation Platform

Enterprise-grade, AI-powered accounting automation for Chartered Accountants, Tax Consultants, SMEs and Enterprises. Upload bank statements, GST/TDS reports, invoices and financial documents — BanksBook extracts transactions, auto-classifies ledgers, generates ICAI-compliant Trial Balance / P&L / Balance Sheet / Cash Flow / Fund Flow, and exports to Excel / PDF / Tally XML / GST JSON.

> **Status:** This is a runnable scaffold of the full platform. The architecture, database, API surface, AI microservice and UI are all in place. The core flows (upload → OCR/AI parse → ledger mapping → entries → reports → export) are wired end-to-end. Some advanced surfaces (WhatsApp, voice, full Schedule III line templates, 2FA UI) are stubbed with the right interfaces so they can be extended without re-architecting.

---

## Architecture

```
┌────────────────┐     ┌──────────────────┐     ┌─────────────────────┐
│  Next.js UI    │────▶│  Node/Express    │────▶│  PostgreSQL         │
│  Tailwind/Sh.  │     │  REST API + JWT  │     │  Redis (cache/queue)│
└────────────────┘     └────────┬─────────┘     └─────────────────────┘
                                │
                                ▼
                       ┌──────────────────┐
                       │  Python FastAPI  │
                       │  AI Microservice │
                       │  OCR · NLP · LLM │
                       └────────┬─────────┘
                                │
                                ▼
                       ┌──────────────────┐
                       │ Tesseract / Pad. │
                       │ Ollama / DeepSeek│
                       └──────────────────┘
```

| Layer        | Tech                                                                    |
|--------------|-------------------------------------------------------------------------|
| Frontend     | Next.js 14 (App Router), TypeScript, Tailwind CSS, shadcn-style UI      |
| Backend API  | Node.js 22, Express, TypeScript, JWT, Multer, BullMQ                    |
| AI Service   | Python 3.11, FastAPI, Tesseract, pdfplumber, pandas, scikit-learn       |
| Database     | PostgreSQL 16                                                           |
| Cache/Queue  | Redis 7                                                                 |
| LLM          | Ollama (local) or DeepSeek API (configurable)                           |
| Container    | Docker Compose                                                          |

---

## Quick Start (Localhost)

Prerequisites: Docker & Docker Compose.

```bash
git clone <this-repo>
cd banksbook
cp .env.example .env
./scripts/setup.sh          # builds images, runs migrations, seeds demo data
docker compose up
```

Then open:
- UI:        http://localhost:3000
- API:       http://localhost:4000/api/health
- AI svc:    http://localhost:8000/docs
- Postgres:  localhost:5432 (banksbook / banksbook)

Demo login (seeded): `admin@banksbook.local` / `Admin@12345`

See [`docs/INSTALL.md`](docs/INSTALL.md) for a non-Docker setup and [`docs/AWS_DEPLOY.md`](docs/AWS_DEPLOY.md) for VPS deployment.

---

## Feature Map

| Capability                                | Status     | Location                                         |
|-------------------------------------------|------------|--------------------------------------------------|
| Multi-company, multi-FY, multi-user, RBAC | ✅ schema + API | `db/schema.sql`, `backend/src/routes/auth.ts` |
| File upload (PDF/Excel/CSV/Word/Image)    | ✅         | `backend/src/routes/uploads.ts`                  |
| OCR (Tesseract) + PDF text extraction     | ✅         | `ai-service/app/services/ocr_engine.py`          |
| Smart narration analyzer (NLP regex+ML)   | ✅         | `ai-service/app/services/narration_analyzer.py`  |
| AI ledger mapping engine + memory         | ✅         | `ai-service/app/services/ledger_classifier.py`   |
| Local LLM (Ollama) / DeepSeek             | ✅ client  | `ai-service/app/services/llm_client.py`          |
| Trial Balance / P&L / Balance Sheet       | ✅         | `backend/src/services/reportEngine.ts`           |
| Cash Flow / Fund Flow                     | ✅ basic   | `backend/src/services/reportEngine.ts`           |
| Reconciliation (Bank/GST 2A·2B/26AS/TDS)  | ✅ scaffold| `backend/src/routes/reconciliation.ts`           |
| Suspense detection + confidence score     | ✅         | `ai-service/app/services/ledger_classifier.py`   |
| Excel / PDF / Tally XML / JSON export     | ✅         | `backend/src/services/exportService.ts`          |
| KPI dashboard, ratios, alerts             | ✅         | `frontend/app/page.tsx`                          |
| Audit log                                 | ✅         | `db/schema.sql` + middleware                     |
| WhatsApp / Email / Voice                  | 🟡 stubs   | `backend/src/services/integrations/`             |
| 2FA                                       | 🟡 schema  | extend `auth.ts` with TOTP                       |

---

## Project Layout

```
banksbook/
├── docker-compose.yml
├── .env.example
├── scripts/setup.sh
├── frontend/                # Next.js + Tailwind + shadcn-style
├── backend/                 # Node.js + Express + Prisma-less SQL
├── ai-service/              # Python FastAPI microservice
├── db/                      # SQL schema + seed data
└── docs/                    # API, architecture, DB, AWS deploy
```

## Compliance Notes

- Account groupings follow **Schedule III, Companies Act 2013** (default Indian GAAP grouping in `db/seed.sql`).
- ICAI standards (AS / Ind AS) — chart of accounts and disclosure schedules are templated in `docs/COMPLIANCE.md`.
- GST / TDS / 26AS reconciliation modules use standard CSV/JSON formats from the GSTN and TRACES portals.

## License

Proprietary. © 2026 BanksBook.
