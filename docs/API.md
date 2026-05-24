# BanksBook — REST API

Base URL: `http://localhost:4000`

All `/api/*` endpoints (except `/auth/login` and `/health`) require:

```
Authorization: Bearer <jwt>
X-Company-Id:  <company_uuid>
```

The JWT is obtained from `/api/auth/login` and embeds the user's accessible
companies. Sending `X-Company-Id` with a company the user does not belong to
returns `403`.

## Auth

### `POST /api/auth/login`
```json
{ "email": "admin@banksbook.local", "password": "Admin@12345" }
```
→ `{ token, user, companies: [uuid] }`

## Companies

| Method | Path                                      | Description                  |
|--------|-------------------------------------------|------------------------------|
| GET    | `/api/companies`                          | List my companies            |
| POST   | `/api/companies`                          | Create company               |
| GET    | `/api/companies/:id/financial-years`      | List FYs                     |

## Ledgers & Mapping

| Method | Path                                    | Description                                |
|--------|-----------------------------------------|--------------------------------------------|
| GET    | `/api/ledgers/groups`                   | Schedule III groups                        |
| GET    | `/api/ledgers?q=...`                    | Search ledgers                             |
| POST   | `/api/ledgers`                          | Create ledger                              |
| GET    | `/api/ledgers/mapping-rules`            | List rules (global + company)              |
| POST   | `/api/ledgers/teach`                    | Add a mapping rule from a corrected entry  |

## Uploads

| Method | Path                  | Description                                                |
|--------|-----------------------|------------------------------------------------------------|
| POST   | `/api/uploads`        | multipart/form-data: `file`, `kind`. SHA-256 dedup.        |
| GET    | `/api/uploads`        | List uploads (latest 200)                                  |
| GET    | `/api/uploads/:id`    | Status + parsed_summary                                    |

`kind` ∈ `bank_statement | invoice | gst_2a | gst_2b | 26as | tds | financials | other`

## Bank Transactions

| Method | Path                                | Description                                         |
|--------|-------------------------------------|-----------------------------------------------------|
| GET    | `/api/transactions/bank?status=...` | `unposted | posted | suspense | all`                |
| POST   | `/api/transactions/bank/post`       | Post a bank txn into a 2-leg voucher                |

```json
POST /api/transactions/bank/post
{ "bank_txn_id": "...", "ledger_id": "...", "fy_id": "..." }
```

## Vouchers (manual journal entries)

| Method | Path                       | Description                                    |
|--------|----------------------------|------------------------------------------------|
| POST   | `/api/vouchers`            | Create. Server enforces ΣDr = ΣCr.             |
| GET    | `/api/vouchers`            | List                                           |
| GET    | `/api/vouchers/:id`        | Header + lines                                 |

```json
POST /api/vouchers
{
  "fy_id": "...",
  "voucher_type": "JV",
  "voucher_date": "2025-08-15",
  "narration": "Depreciation Aug-25",
  "lines": [
    { "ledger_id": "...", "dc": "D", "amount": 10000.00 },
    { "ledger_id": "...", "dc": "C", "amount": 10000.00 }
  ]
}
```

## Reports

| Method | Path                                   | Description                  |
|--------|----------------------------------------|------------------------------|
| GET    | `/api/reports/trial-balance?fy_id=`    | Schedule III TB              |
| GET    | `/api/reports/profit-and-loss?fy_id=`  | P&L grouped                  |
| GET    | `/api/reports/balance-sheet?fy_id=`    | Schedule III vertical BS     |
| GET    | `/api/reports/cash-flow?fy_id=`        | Indirect method              |
| GET    | `/api/reports/fund-flow?fy_id=`        | Sources/applications         |
| GET    | `/api/reports/ledger/:id?fy_id=`       | Ledger drill-down            |

## Reconciliation

| Method | Path                                          | Description                          |
|--------|-----------------------------------------------|--------------------------------------|
| POST   | `/api/reconciliation/run`                     | `{kind: bank|gst_2a|gst_2b|tds|26as}`|
| GET    | `/api/reconciliation/runs`                    | History                              |
| GET    | `/api/reconciliation/runs/:id/items`          | Detailed items                       |

## Exports

All export routes accept `?fy_id=...` and stream a download.

| Method | Path                                       | Format          |
|--------|--------------------------------------------|-----------------|
| GET    | `/api/exports/trial-balance.xlsx`          | Excel           |
| GET    | `/api/exports/trial-balance.pdf`           | PDF             |
| GET    | `/api/exports/vouchers.tally.xml`          | Tally XML import|
| GET    | `/api/exports/all.json`                    | Combined JSON   |

## Dashboard

| Method | Path                                 | Description                       |
|--------|--------------------------------------|-----------------------------------|
| GET    | `/api/dashboard/kpis?fy_id=`         | Headline numbers, ratios, alerts  |

## AI Service (internal — port 8000)

| Method | Path                          | Notes                                              |
|--------|-------------------------------|----------------------------------------------------|
| POST   | `/parse/bank-statement`       | multipart `file`                                   |
| POST   | `/parse/invoice`              |                                                    |
| POST   | `/parse/gst`                  | accepts GSTN JSON, XLSX, CSV                       |
| POST   | `/parse/tds`                  |                                                    |
| POST   | `/parse/generic`              | text fallback                                      |
| POST   | `/classify/bulk`              | `{items:[{id,narration}]}` → ledger suggestions    |
| POST   | `/chat`                       | accountant-assistant chat                          |
