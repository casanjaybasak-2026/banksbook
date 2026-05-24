# BanksBook — Database Schema

Defined in `db/schema.sql`. PostgreSQL 16. Money columns are `NUMERIC(18,2)`,
timestamps are `TIMESTAMPTZ` (UTC).

## ER overview

```
companies ─┬─< financial_years
           ├─< branches
           ├─< user_company_roles >─ users
           ├─< ledger_groups ─< ledgers ─< sub_ledgers
           │                              └─< voucher_lines
           ├─< vouchers ─< voucher_lines
           ├─< uploads ─< bank_transactions
           ├─< bank_accounts ─< bank_transactions
           ├─< mapping_rules
           ├─< ai_training_samples
           ├─< gst_returns ─< gst_invoices
           ├─< tds_entries
           ├─< reconciliation_runs ─< reconciliation_items
           └─< audit_logs
```

## Key tables

### `companies`
Tenant root. PAN/GSTIN/CIN/state code/business_type (`trading|manufacturing|service|mixed`).

### `users` + `user_company_roles` + `roles`
Many-to-many. Default roles seeded: `ca_admin`, `accountant`, `auditor`, `client`.
Email uniqueness enforced via `LOWER(email)` index (no citext extension required).

### `financial_years`
Per-company. Locked FYs cannot accept new vouchers (enforced in app layer).

### `ledger_groups` (Schedule III)
- `nature` ∈ `asset | liability | equity | income | expense`
- `schedule3_bucket` ∈ `BS_EQUITY | BS_NCL | BS_CL | BS_NCA | BS_CA | PL_REV | PL_OI | PL_DE | PL_IE | PL_FC | PL_DEP`
- `parent_id` → tree.

### `ledgers`
- `group_id` → `ledger_groups`
- `opening_balance` + `opening_dc`
- Booleans: `is_bank`, `is_cash`
- `metadata` JSONB for free-form attributes (mark MSME, GST type, etc.)

### `vouchers` + `voucher_lines`
- `(company_id, fy_id, voucher_type, voucher_no)` unique.
- `source` ∈ `manual | bank_import | invoice_ocr | gst_import | tds_import`
- App layer enforces ΣDr = ΣCr per voucher.

### `bank_transactions`
- AI-derived columns: `detected_party`, `detected_gstin`, `detected_pan`, `detected_upi`,
  `suggested_ledger_id`, `confidence`, `is_suspense`.
- Once posted, `voucher_id` points to the resulting JV.
- Trigram index on `description` for fast fuzzy search.

### `mapping_rules`
- Pluggable kinds: `regex | contains | exact | vendor_gstin | upi_handle`.
- Rule evaluation order = `priority`.
- `learned_from` references the original narration that taught the rule.

### `gst_returns` / `gst_invoices`
GSTR-1, 2A, 2B, 3B. `gst_invoices.match_status` ∈
`unmatched | matched | partial | mismatch`.

### `tds_entries`
26AS / TRACES exports. `type ∈ payable|receivable`.

### `reconciliation_runs` / `reconciliation_items`
A run is a snapshot. Items hold left/right refs and amounts with status =
`matched | partial | left_only | right_only | mismatch`.

### `audit_logs`
`(company_id, user_id, action, entity, entity_id, before_state, after_state, ip, ua)`.
Append-only. Indexed by `(company_id, created_at DESC)`.

### `jobs`
Lightweight async queue for OCR / heavy parsing. Status: `queued|running|done|failed`.

## Conventions

- **UUIDs** everywhere via `gen_random_uuid()` (`pgcrypto`).
- **Money**: never `FLOAT`. `NUMERIC(18,2)` covers ₹999,999,999,999,999.99.
- **JSONB** for `metadata`, `raw`, `summary`, `before/after_state`.
- **Trigram index** (`pg_trgm`) on `ledgers.name` and `bank_transactions.description`
  for sub-second fuzzy search on lakhs of rows.
- **Triggers**: `set_updated_at` on `companies`, `ledgers`. Voucher balance is
  enforced in the app layer (cleaner errors); the placeholder trigger function
  documents the constraint.

## Backups

```bash
pg_dump -Fc banksbook > banksbook-$(date +%F).dump
pg_restore -d banksbook banksbook-2026-04-01.dump
```

For point-in-time recovery, enable WAL archiving (`archive_mode=on`) and
configure `pg_basebackup` to a separate volume.
