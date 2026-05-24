#!/usr/bin/env bash
# BanksBook one-click localhost setup
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==> BanksBook setup"

if [ ! -f .env ]; then
  echo "==> Creating .env from .env.example"
  cp .env.example .env
fi

echo "==> Building Docker images (this may take a few minutes the first time)"
docker compose build

echo "==> Starting Postgres + Redis"
docker compose up -d postgres redis

echo "==> Waiting for Postgres to be ready"
for i in {1..30}; do
  if docker compose exec -T postgres pg_isready -U banksbook >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "==> Schema and seed data are auto-applied on first run via /docker-entrypoint-initdb.d"

echo "==> Starting all services"
docker compose up -d

echo ""
echo "BanksBook is up:"
echo "  UI:        http://localhost:3000"
echo "  API:       http://localhost:4000/api/health"
echo "  AI:        http://localhost:8000/docs"
echo ""
echo "Demo login: admin@banksbook.local / Admin@12345"
