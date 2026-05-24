import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { audit } from '../middleware/audit';

export const reconciliationRouter = Router();
reconciliationRouter.use(requireAuth, requireCompany);

const runSchema = z.object({
  kind: z.enum(['bank', 'gst_2a', 'gst_2b', '26as', 'tds', 'vendor', 'loan']),
  period_start: z.string().optional(),
  period_end: z.string().optional(),
});

reconciliationRouter.post('/run', async (req, res) => {
  const d = runSchema.parse(req.body);

  const { rows } = await pool.query(
    `INSERT INTO reconciliation_runs (company_id, kind, period_start, period_end, summary, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [req.companyId, d.kind, d.period_start || null, d.period_end || null, '{}', req.auth!.sub]
  );
  const runId = rows[0].id as string;

  const summary = await runReconciliation(req.companyId!, runId, d.kind, d.period_start, d.period_end);

  await pool.query(`UPDATE reconciliation_runs SET summary = $1 WHERE id = $2`, [summary, runId]);
  await audit(req, 'run_reconciliation', 'reconciliation_runs', runId, null, d);
  res.status(201).json({ id: runId, summary });
});

reconciliationRouter.get('/runs', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, kind, period_start, period_end, summary, created_at
       FROM reconciliation_runs WHERE company_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [req.companyId]
  );
  res.json({ runs: rows });
});

reconciliationRouter.get('/runs/:id/items', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM reconciliation_items WHERE run_id = $1 ORDER BY id LIMIT 5000`,
    [req.params.id]
  );
  res.json({ items: rows });
});

async function runReconciliation(
  companyId: string, runId: string, kind: string,
  start?: string, end?: string
) {
  // For each kind, build a left vs right set and produce reconciliation_items.
  // Implementations are intentionally simple here — each is a clear extension point.
  const out = { matched: 0, partial: 0, left_only: 0, right_only: 0, mismatch: 0 };

  if (kind === 'bank') {
    // Bank statement (bank_transactions) vs Books (voucher_lines on bank ledger)
    const { rows } = await pool.query(
      `SELECT bt.id, bt.txn_date, bt.description, bt.debit, bt.credit, bt.voucher_id
         FROM bank_transactions bt
        WHERE bt.company_id = $1
          AND ($2::date IS NULL OR bt.txn_date >= $2::date)
          AND ($3::date IS NULL OR bt.txn_date <= $3::date)`,
      [companyId, start || null, end || null]
    );
    for (const r of rows) {
      const status = r.voucher_id ? 'matched' : 'left_only';
      out[status as keyof typeof out]++;
      await pool.query(
        `INSERT INTO reconciliation_items (run_id, left_ref, right_ref, left_amount, right_amount, diff_amount, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [runId, r.id, r.voucher_id || null, Number(r.debit) || Number(r.credit), null,
         null, status, r.description]
      );
    }
  } else if (kind === 'gst_2a' || kind === 'gst_2b') {
    // Compare gst_invoices with purchase vouchers by (party_gstin, invoice_no, total)
    const { rows } = await pool.query(
      `SELECT gi.id, gi.party_gstin, gi.invoice_no, gi.total, gi.match_status
         FROM gst_invoices gi
         JOIN gst_returns gr ON gr.id = gi.gst_return_id
        WHERE gr.company_id = $1 AND gr.return_type = $2`,
      [companyId, kind === 'gst_2a' ? 'GSTR2A' : 'GSTR2B']
    );
    for (const r of rows) {
      const status = r.match_status || 'left_only';
      out[(status as keyof typeof out)] = (out[status as keyof typeof out] || 0) + 1;
      await pool.query(
        `INSERT INTO reconciliation_items (run_id, left_ref, left_amount, status, notes)
         VALUES ($1,$2,$3,$4,$5)`,
        [runId, r.id, r.total, status, `${r.party_gstin} / ${r.invoice_no}`]
      );
    }
  } else if (kind === 'tds' || kind === '26as') {
    const { rows } = await pool.query(
      `SELECT id, deductee_pan, section, tds_amount, matched_voucher
         FROM tds_entries WHERE company_id = $1`, [companyId]);
    for (const r of rows) {
      const status = r.matched_voucher ? 'matched' : 'left_only';
      out[status as keyof typeof out]++;
      await pool.query(
        `INSERT INTO reconciliation_items (run_id, left_ref, left_amount, status, notes)
         VALUES ($1,$2,$3,$4,$5)`,
        [runId, r.id, r.tds_amount, status, `${r.section} / ${r.deductee_pan}`]);
    }
  }

  return out;
}
