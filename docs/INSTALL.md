# BanksBook — Installation Guide

## 1. Prerequisites

| Tool          | Version  | Why                              |
|---------------|----------|----------------------------------|
| Docker        | ≥ 24     | One-command bring-up             |
| Docker Compose| ≥ 2.20   | Multi-service orchestration      |
| Git           | any      | Source                           |
| (Optional) Ollama | ≥ 0.3 | Local LLM if you want offline AI |

For non-Docker dev:

| Tool        | Version |
|-------------|---------|
| Node.js     | 22 LTS  |
| Python      | 3.11    |
| PostgreSQL  | 16      |
| Redis       | 7       |
| Tesseract   | 5       |
| Poppler     | any     |

## 2. One-command setup (Docker)

```bash
git clone <repo> banksbook
cd banksbook
cp .env.example .env
./scripts/setup.sh
```

The script:

1. Creates `.env` if missing.
2. Builds all images (`postgres`, `redis`, `ai-service`, `backend`, `frontend`).
3. Starts Postgres first and waits for it to become healthy. The schema and
   seed data in `db/schema.sql` and `db/seed.sql` are auto-applied via
   `/docker-entrypoint-initdb.d` on first boot.
4. Starts the remaining services.

Open:

- UI:        http://localhost:3000
- API:       http://localhost:4000/api/health
- AI svc:    http://localhost:8000/docs

Default admin (created by `backend/src/bootstrap.ts` on first boot):
`admin@banksbook.local` / `Admin@12345`. Override via `BOOTSTRAP_ADMIN_EMAIL`,
`BOOTSTRAP_ADMIN_PASSWORD` in `.env`.

## 3. Local dev (no Docker)

```bash
# Postgres + Redis
brew services start postgresql@16
brew services start redis
createdb banksbook
psql banksbook -f db/schema.sql -f db/seed.sql

# Backend
cd backend
npm install
DATABASE_URL=postgres://localhost/banksbook \
JWT_SECRET=dev-secret \
AI_SERVICE_URL=http://localhost:8000 \
npm run dev

# AI service
cd ../ai-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
LLM_PROVIDER=none uvicorn app.main:app --reload --port 8000

# Frontend
cd ../frontend
npm install
NEXT_PUBLIC_API_BASE=http://localhost:4000 npm run dev
```

## 4. LLM configuration

### Ollama (recommended for local / offline)

```bash
# On the host (not inside Docker):
ollama pull llama3.1
ollama serve     # starts at 127.0.0.1:11434
```

In `.env`:

```
LLM_PROVIDER=ollama
OLLAMA_HOST=http://host.docker.internal:11434
OLLAMA_MODEL=llama3.1
```

### DeepSeek API

```
LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-...
DEEPSEEK_MODEL=deepseek-chat
```

### Disable LLM

```
LLM_PROVIDER=none
```

The classifier gracefully falls back to deterministic rules + Suspense A/c.

## 5. Common issues

| Symptom                                              | Fix                                                                       |
|------------------------------------------------------|---------------------------------------------------------------------------|
| `relation "users" does not exist` on first run       | Postgres init scripts run only on a fresh volume. `docker compose down -v` then `up`. |
| Frontend can't reach API                             | Confirm `NEXT_PUBLIC_API_BASE` and CORS settings.                         |
| OCR returns empty for scanned PDF                    | Ensure `poppler-utils` and `tesseract-ocr` are installed (Docker image already does). |
| Ollama `connection refused` from container           | On Linux, add `--add-host=host.docker.internal:host-gateway` (already in compose). |
