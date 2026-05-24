# Compliance Notes

BanksBook ships with templates aligned to:

- **ICAI Accounting Standards (AS) / Ind AS** — for chart of accounts grouping
  and disclosure schedule generation.
- **Schedule III, Companies Act 2013** — vertical Balance Sheet & Statement of
  Profit and Loss buckets, encoded in `ledger_groups.schedule3_bucket`.
- **MSME** — `companies.metadata` accepts `{"msme": {...}}` (UDYAM number,
  category, registration date) for the MSME disclosure note.
- **GST** — GSTR-1, 2A, 2B, 3B parsers and reconciliation.
- **TDS / 26AS** — TRACES exports parsed via `ai-service/app/services/tds_parser.py`.

## Schedule III bucket reference

| Bucket       | Where it lands                        | Examples                                    |
|--------------|---------------------------------------|---------------------------------------------|
| `BS_EQUITY`  | Equity & Liabilities → Shareholders'  | Share Capital, Reserves & Surplus, P&L A/c  |
| `BS_NCL`     | Non-Current Liabilities               | Long-term borrowings, deferred tax          |
| `BS_CL`      | Current Liabilities                   | Sundry Creditors, GST/TDS payable, ST loans |
| `BS_NCA`     | Non-Current Assets                    | PPE, Investments, Goodwill                  |
| `BS_CA`      | Current Assets                        | Inventories, Debtors, Cash, Bank, Loans/Adv |
| `PL_REV`     | Revenue from Operations               | Sales A/c, Service income                   |
| `PL_OI`      | Other Income                          | Interest received, FX gain                  |
| `PL_DE`      | Direct Expenses / COGS                | Purchases, Direct labour, Carriage inwards  |
| `PL_IE`      | Other Indirect Expenses               | Rent, Salaries, Office, Travel              |
| `PL_FC`      | Finance Costs                         | Interest on loans, Bank charges             |
| `PL_DEP`     | Depreciation & Amortisation           | Depreciation A/c                            |

## Audit trail

Every state change writes to `audit_logs`. Capture includes:

- `action` (e.g. `create_voucher`, `post_bank_txn`, `teach_mapping`)
- `entity` + `entity_id`
- `before_state` / `after_state` JSON
- `ip`, `user_agent`

Audit-ready reports can be exported via `/api/exports/all.json` (combined TB+PL+BS)
or rolled into a CA-specific Audit Schedules pack (extension point in
`backend/src/services/exportService.ts`).

## Depreciation

`db/seed.sql` includes a `Depreciation A/c` ledger under the `DEPRECIATION` group
(`schedule3_bucket = PL_DEP`). The spec's "automatic depreciation" feature is
implemented as a scheduled job (extension point):

- Companies Act 2013 Schedule II: useful-life-based, straight-line or WDV.
- Income-tax Act: block-of-assets, WDV.

Both can co-exist: post one set under `Depreciation A/c (Books)` and the
other under `Depreciation A/c (Income-tax)` — naming is free-form. The
report engine picks both up under `PL_DEP`; only the books version flows
into financial statements.
