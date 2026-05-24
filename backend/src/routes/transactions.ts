import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { HttpError } from '../middleware/error';
import { audit } from '../middleware/audit';

export const transactionsRouter = Router();
transactionsRouter.use(requireAuth, requireCompany);

/** List bank transactions, optionally filtered. */
transactionsRouter.get('/bank', async (req, res) => {
  const status = (req.query.status as string) || 'all';
  const limit = Math.min(Number(req.query.limit || 200), 1000);

  let where = `WHERE bt.company_id = $1`;
  if (status === 'suspense') where += ` AND bt.is_suspense = TRUE`;
  if (status === 'unposted') where += ` AND bt.voucher_id IS NULL`;
  if (status === 'posted')   where += ` AND bt.voucher_id IS NOT NULL`;

  const { rows } = await pool.query(
    `SELECT bt.id, bt.txn_date, bt.description, bt.debit, bt.credit, bt.balance,
            bt.detected_party, bt.detected_gstin, bt.detected_pan, bt.detected_upi,
            bt.confidence, bt.is_suspense, bt.voucher_id,
            sl.id AS suggested_ledger_id, sl.name AS suggested_ledger_name
       FROM bank_transactions bt
       LEFT JOIN ledgers sl ON sl.id = bt.suggested_ledger_id
       ${where}
      ORDER BY bt.txn_date DESC, bt.id DESC
      LIMIT $2`,
    [req.companyId, limit]
  );
  res.json({ transactions: rows });
});

/** Post a bank transaction to a voucher (single-leg → contra of bank ledger). */
const postSchema = z.object({
  bank_txn_id: z.string().uuid(),
  ledger_id: z.string().uuid(),
  voucher_type: z.enum(['BR', 'BP', 'JV']).optional(),
  narration: z.string().optional(),
  fy_id: z.string().uuid(),
});

transactionsRouter.post('/bank/post', async (req, res) => {
  const d = postSchema.parse(req.body);

  const { rows: txnRows } = await pool.query(
    `SELECT bt.*, ba.ledger_id AS bank_ledger_id
       FROM bank_transactions bt
       LEFT JOIN bank_accounts ba ON ba.id = bt.bank_account_id
      WHERE bt.id = $1 AND bt.company_id = $2`,
    [d.bank_txn_id, req.companyId]
  );
  const t = txnRows[0];
  if (!t) throw new HttpError(404, 'Transaction not found');
  if (t.voucher_id) throw new HttpError(400, 'Already posted');
  if (!t.bank_ledger_id) throw new HttpError(400, 'Bank account ledger not configured');

  const debit = Number(t.debit || 0);
  const credit = Number(t.credit || 0);
  const isReceipt = credit > 0;
  const amount = isReceipt ? credit : debit;
  const vtype = d.voucher_type || (isReceipt ? 'BR' : 'BP');

  const voucherId = await withTx(async (c) => {
    const seq = await c.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(voucher_no,'\\D','','g'),'') AS INT)),0)+1 AS next
         FROM vouchers WHERE company_id=$1 AND fy_id=$2 AND voucher_type=$3`,
      [req.companyId, d.fy_id, vtype]
    );
    const vno = `${vtype}-${String(seq.rows[0].next).padStart(5, '0')}`;
    const v = await c.query(
      `INSERT INTO vouchers (company_id, fy_id, voucher_type, voucher_no, voucher_date,
                             narration, source, source_ref, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'bank_import',$7,$8) RETURNING id`,
      [req.companyId, d.fy_id, vtype, vno, t.txn_date,
       d.narration || t.description, d.bank_txn_id, req.auth!.sub]
    );
    const vid = v.rows[0].id as string;

    // Receipt:  Bank Dr. / Ledger Cr.
    // Payment: Ledger Dr. / Bank Cr.
    if (isReceipt) {
      await c.query(
        `INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, dc, amount, narration)
         VALUES ($1, 1, $2, 'D', $3, $4), ($1, 2, $5, 'C', $3, $4)`,
        [vid, t.bank_ledger_id, amount, d.narration || t.description, d.ledger_id]
      );
    } else {
      await c.query(
        `INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, dc, amount, narration)
         VALUES ($1, 1, $2, 'D', $3, $4), ($1, 2, $5, 'C', $3, $4)`,
        [vid, d.ledger_id, amount, d.narration || t.description, t.bank_ledger_id]
      );
    }

    await c.query(
      `UPDATE bank_transactions SET voucher_id=$1, is_suspense=FALSE WHERE id=$2`,
      [vid, d.bank_txn_id]
    );
    return vid;
  });

  await audit(req, 'post_bank_txn', 'vouchers', voucherId, null,
    { bank_txn_id: d.bank_txn_id, ledger_id: d.ledger_id, amount });

  res.status(201).json({ voucher_id: voucherId, amount });
});
