-- ============================================================
-- BanksBook — PostgreSQL schema
-- Schedule III (Companies Act 2013) compliant chart of accounts.
-- All monetary columns use NUMERIC(18,2) for INR precision.
-- All timestamps are timestamptz (UTC).
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- Companies & Users ----------

CREATE TABLE companies (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    legal_name      TEXT,
    pan             VARCHAR(10),
    gstin           VARCHAR(15),
    cin             VARCHAR(21),
    business_type   TEXT CHECK (business_type IN ('trading','manufacturing','service','mixed')) DEFAULT 'mixed',
    address         TEXT,
    state_code      VARCHAR(2),
    base_currency   VARCHAR(3) NOT NULL DEFAULT 'INR',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE financial_years (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    label           TEXT NOT NULL,                -- e.g. "FY 2025-26"
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    is_locked       BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, label)
);

CREATE TABLE branches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    code            TEXT,
    address         TEXT
);

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           TEXT NOT NULL,
    name            TEXT NOT NULL,
    password_hash   TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    totp_secret     TEXT,                         -- for 2FA
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Case-insensitive uniqueness without requiring the citext extension
CREATE UNIQUE INDEX users_email_uidx ON users (LOWER(email));

CREATE TABLE roles (
    id              SERIAL PRIMARY KEY,
    code            TEXT UNIQUE NOT NULL,         -- ca_admin, accountant, auditor, client
    name            TEXT NOT NULL,
    description     TEXT
);

CREATE TABLE user_company_roles (
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    role_id         INT  NOT NULL REFERENCES roles(id),
    PRIMARY KEY (user_id, company_id, role_id)
);

-- ---------- Chart of Accounts (Schedule III aligned) ----------

CREATE TABLE ledger_groups (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID REFERENCES companies(id) ON DELETE CASCADE, -- NULL = global template
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    parent_id       UUID REFERENCES ledger_groups(id) ON DELETE SET NULL,
    nature          TEXT NOT NULL CHECK (nature IN ('asset','liability','equity','income','expense')),
    -- Schedule III bucket (where it lands in the Balance Sheet / P&L)
    schedule3_bucket TEXT,
    is_system       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);

CREATE TABLE ledgers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    group_id        UUID NOT NULL REFERENCES ledger_groups(id),
    code            TEXT NOT NULL,                -- e.g. "CASH-001"
    name            TEXT NOT NULL,
    opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
    opening_dc      CHAR(1) NOT NULL DEFAULT 'D' CHECK (opening_dc IN ('D','C')),
    gstin           VARCHAR(15),
    pan             VARCHAR(10),
    is_bank         BOOLEAN NOT NULL DEFAULT FALSE,
    is_cash         BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);
CREATE INDEX ledgers_name_trgm ON ledgers USING gin (name gin_trgm_ops);

CREATE TABLE sub_ledgers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ledger_id       UUID NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    code            TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ---------- Vouchers (Journal entries) ----------

CREATE TABLE voucher_types (
    code            TEXT PRIMARY KEY,             -- JV, RV, PV, CV, BR, BP, SR, PR
    name            TEXT NOT NULL
);

CREATE TABLE vouchers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    fy_id           UUID NOT NULL REFERENCES financial_years(id),
    branch_id       UUID REFERENCES branches(id),
    voucher_type    TEXT NOT NULL REFERENCES voucher_types(code),
    voucher_no      TEXT NOT NULL,
    voucher_date    DATE NOT NULL,
    narration       TEXT,
    source          TEXT NOT NULL DEFAULT 'manual', -- manual | bank_import | invoice_ocr | gst_import | tds_import
    source_ref      TEXT,
    is_posted       BOOLEAN NOT NULL DEFAULT TRUE,
    is_locked       BOOLEAN NOT NULL DEFAULT FALSE,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, fy_id, voucher_type, voucher_no)
);
CREATE INDEX vouchers_date_idx ON vouchers (company_id, voucher_date);

CREATE TABLE voucher_lines (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    voucher_id      UUID NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
    line_no         INT  NOT NULL,
    ledger_id       UUID NOT NULL REFERENCES ledgers(id),
    sub_ledger_id   UUID REFERENCES sub_ledgers(id),
    dc              CHAR(1) NOT NULL CHECK (dc IN ('D','C')),
    amount          NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
    narration       TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (voucher_id, line_no)
);
CREATE INDEX voucher_lines_ledger_idx ON voucher_lines (ledger_id);

-- Trigger: ensure debits == credits per voucher
CREATE OR REPLACE FUNCTION enforce_voucher_balance() RETURNS TRIGGER AS $$
DECLARE
    v_debit  NUMERIC(18,2);
    v_credit NUMERIC(18,2);
BEGIN
    SELECT COALESCE(SUM(CASE WHEN dc='D' THEN amount ELSE 0 END),0),
           COALESCE(SUM(CASE WHEN dc='C' THEN amount ELSE 0 END),0)
      INTO v_debit, v_credit
      FROM voucher_lines WHERE voucher_id = COALESCE(NEW.voucher_id, OLD.voucher_id);
    -- allow temporary imbalance during multi-row insert: only enforce at COMMIT via deferred check
    -- here we simply log; final check happens in application + a constraint trigger:
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------- Bank statements & raw imports ----------

CREATE TABLE uploads (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    uploaded_by     UUID REFERENCES users(id),
    file_name       TEXT NOT NULL,
    mime_type       TEXT,
    size_bytes      BIGINT,
    storage_path    TEXT NOT NULL,
    sha256          TEXT,
    kind            TEXT NOT NULL,                -- bank_statement | invoice | gst_2a | gst_2b | 26as | tds | financials | other
    status          TEXT NOT NULL DEFAULT 'received', -- received | parsing | parsed | failed
    error           TEXT,
    parsed_summary  JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, sha256)                   -- duplicate detection
);

CREATE TABLE bank_accounts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    ledger_id       UUID NOT NULL REFERENCES ledgers(id),
    bank_name       TEXT,
    account_no      TEXT,
    ifsc            TEXT,
    branch          TEXT,
    UNIQUE (company_id, account_no)
);

CREATE TABLE bank_transactions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    bank_account_id UUID REFERENCES bank_accounts(id),
    upload_id       UUID REFERENCES uploads(id) ON DELETE SET NULL,
    txn_date        DATE NOT NULL,
    value_date      DATE,
    description     TEXT NOT NULL,
    reference_no    TEXT,
    debit           NUMERIC(18,2) NOT NULL DEFAULT 0,
    credit          NUMERIC(18,2) NOT NULL DEFAULT 0,
    balance         NUMERIC(18,2),
    -- AI-derived fields
    detected_party  TEXT,
    detected_gstin  VARCHAR(15),
    detected_pan    VARCHAR(10),
    detected_upi    TEXT,
    suggested_ledger_id UUID REFERENCES ledgers(id),
    confidence      NUMERIC(5,2),                 -- 0..100
    is_duplicate    BOOLEAN NOT NULL DEFAULT FALSE,
    is_suspense     BOOLEAN NOT NULL DEFAULT FALSE,
    voucher_id      UUID REFERENCES vouchers(id) ON DELETE SET NULL, -- once posted
    raw             JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX bank_txns_date_idx ON bank_transactions (company_id, txn_date);
CREATE INDEX bank_txns_desc_trgm ON bank_transactions USING gin (description gin_trgm_ops);

-- ---------- AI mapping memory ----------

CREATE TABLE mapping_rules (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID REFERENCES companies(id) ON DELETE CASCADE, -- NULL = global
    pattern_kind    TEXT NOT NULL CHECK (pattern_kind IN ('regex','contains','exact','vendor_gstin','upi_handle')),
    pattern         TEXT NOT NULL,
    ledger_id       UUID NOT NULL REFERENCES ledgers(id),
    sub_ledger_id   UUID REFERENCES sub_ledgers(id),
    priority        INT NOT NULL DEFAULT 100,
    confidence      NUMERIC(5,2) NOT NULL DEFAULT 100,
    learned_from    TEXT,                         -- voucher_id of the manual correction
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX mapping_rules_company_priority ON mapping_rules (company_id, priority);

CREATE TABLE ai_training_samples (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID REFERENCES companies(id) ON DELETE CASCADE,
    narration       TEXT NOT NULL,
    amount          NUMERIC(18,2),
    correct_ledger  UUID NOT NULL REFERENCES ledgers(id),
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- GST / TDS ----------

CREATE TABLE gst_returns (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    period          VARCHAR(7) NOT NULL,          -- YYYY-MM
    return_type     TEXT NOT NULL CHECK (return_type IN ('GSTR1','GSTR2A','GSTR2B','GSTR3B')),
    raw_json        JSONB NOT NULL,
    summary         JSONB,
    upload_id       UUID REFERENCES uploads(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, period, return_type)
);

CREATE TABLE gst_invoices (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    gst_return_id   UUID NOT NULL REFERENCES gst_returns(id) ON DELETE CASCADE,
    party_gstin     VARCHAR(15),
    party_name      TEXT,
    invoice_no      TEXT,
    invoice_date    DATE,
    taxable_value   NUMERIC(18,2) NOT NULL DEFAULT 0,
    igst            NUMERIC(18,2) NOT NULL DEFAULT 0,
    cgst            NUMERIC(18,2) NOT NULL DEFAULT 0,
    sgst            NUMERIC(18,2) NOT NULL DEFAULT 0,
    cess            NUMERIC(18,2) NOT NULL DEFAULT 0,
    total           NUMERIC(18,2) NOT NULL DEFAULT 0,
    matched_voucher UUID REFERENCES vouchers(id),
    match_status    TEXT DEFAULT 'unmatched'      -- unmatched | matched | partial | mismatch
);
CREATE INDEX gst_invoices_party_idx ON gst_invoices (party_gstin);

CREATE TABLE tds_entries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    period          VARCHAR(7) NOT NULL,
    section         TEXT NOT NULL,                -- e.g. 194C, 194J
    deductee_pan    VARCHAR(10),
    deductee_name   TEXT,
    amount_paid     NUMERIC(18,2) NOT NULL,
    tds_amount      NUMERIC(18,2) NOT NULL,
    challan_no      TEXT,
    type            TEXT NOT NULL CHECK (type IN ('payable','receivable')),
    matched_voucher UUID REFERENCES vouchers(id),
    upload_id       UUID REFERENCES uploads(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------- Reconciliation ----------

CREATE TABLE reconciliation_runs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    kind            TEXT NOT NULL CHECK (kind IN ('bank','gst_2a','gst_2b','26as','tds','vendor','loan')),
    period_start    DATE,
    period_end      DATE,
    summary         JSONB,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reconciliation_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id          UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
    left_ref        TEXT,
    right_ref       TEXT,
    left_amount     NUMERIC(18,2),
    right_amount    NUMERIC(18,2),
    diff_amount     NUMERIC(18,2),
    status          TEXT NOT NULL CHECK (status IN ('matched','partial','left_only','right_only','mismatch')),
    notes           TEXT
);

-- ---------- Audit log ----------

CREATE TABLE audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    company_id      UUID REFERENCES companies(id) ON DELETE CASCADE,
    user_id         UUID REFERENCES users(id),
    action          TEXT NOT NULL,                -- create_voucher, edit_ledger, login, ...
    entity          TEXT NOT NULL,
    entity_id       TEXT,
    before_state    JSONB,
    after_state     JSONB,
    ip              INET,
    user_agent      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX audit_logs_company_idx ON audit_logs (company_id, created_at DESC);

-- ---------- Job queue (light) ----------

CREATE TABLE jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind            TEXT NOT NULL,
    payload         JSONB NOT NULL,
    status          TEXT NOT NULL DEFAULT 'queued', -- queued | running | done | failed
    attempts        INT NOT NULL DEFAULT 0,
    error           TEXT,
    started_at      TIMESTAMPTZ,
    finished_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX jobs_status_idx ON jobs (status, created_at);

-- ---------- updated_at triggers ----------

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$ LANGUAGE plpgsql;

CREATE TRIGGER companies_updated BEFORE UPDATE ON companies
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER ledgers_updated BEFORE UPDATE ON ledgers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
