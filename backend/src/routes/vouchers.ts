import { Router } from 'express';
import { z } from 'zod';
import { pool, withTx } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { HttpError } from '../middleware/error';
import { audit } from '../middleware/audit';

export const vouchersRouter = Router();
vouchersRouter.use(requireAuth, requireCompany);

const lineSchema = z.object({
  ledger_id: z.string().uuid(),
  sub_ledger_id: z.string().uuid().optional(),
  dc: z.enum(['D', 'C']),
  amount: z.number().positive(),
  narration: z.string().optional(),
});

const createSchema = z.object({
  fy_id: z.string().uuid(),
  voucher_type: z.string().min(2).max(4),
  voucher_date: z.string(),
  narration: z.string().optional(),
  branch_id: z.string().uuid().optional(),
  lines: z.array(lineSchema).min(2),
});

vouchersRouter.post('/', async (req, res) => {
  const d = createSchema.parse(req.body);

  // Enforce balanced debits/credits
  const totDr = d.lines.filter(l => l.dc === 'D').reduce((s, l) => s + l.amount, 0);
  const totCr = d.lines.filter(l => l.dc === 'C').reduce((s, l) => s + l.amount, 0);
  if (Math.abs(totDr - totCr) > 0.005) {
    throw new HttpError(400, `Voucher unbalanced: Dr ${totDr.toFixed(2)} ≠ Cr ${totCr.toFixed(2)}`);
  }

  const id = await withTx(async (c) => {
    const seq = await c.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(regexp_replace(voucher_no,'\\D','','g'),'') AS INT)),0)+1 AS next
         FROM vouchers WHERE company_id=$1 AND fy_id=$2 AND voucher_type=$3`,
      [req.companyId, d.fy_id, d.voucher_type]
    );
    const vno = `${d.voucher_type}-${String(seq.rows[0].next).padStart(5, '0')}`;

    const v = await c.query(
      `INSERT INTO vouchers (company_id, fy_id, voucher_type, voucher_no, voucher_date,
                             narration, branch_id, source, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'manual',$8) RETURNING id`,
      [req.companyId, d.fy_id, d.voucher_type, vno, d.voucher_date,
       d.narration || null, d.branch_id || null, req.auth!.sub]
    );
    const vid = v.rows[0].id as string;

    let lineNo = 1;
    for (const l of d.lines) {
      await c.query(
        `INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, sub_ledger_id, dc, amount, narration)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [vid, lineNo++, l.ledger_id, l.sub_ledger_id || null, l.dc, l.amount, l.narration || null]
      );
    }
    return vid;
  });

  await audit(req, 'create_voucher', 'vouchers', id, null, d);
  res.status(201).json({ id });
});

vouchersRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT v.id, v.voucher_type, v.voucher_no, v.voucher_date, v.narration, v.source,
            COALESCE(SUM(CASE WHEN vl.dc='D' THEN vl.amount END),0) AS amount
       FROM vouchers v LEFT JOIN voucher_lines vl ON vl.voucher_id = v.id
      WHERE v.company_id = $1
      GROUP BY v.id
      ORDER BY v.voucher_date DESC, v.voucher_no DESC
      LIMIT 500`,
    [req.companyId]
  );
  res.json({ vouchers: rows });
});

vouchersRouter.get('/:id', async (req, res) => {
  const { rows: v } = await pool.query(
    `SELECT * FROM vouchers WHERE id=$1 AND company_id=$2`,
    [req.params.id, req.companyId]
  );
  if (!v.length) throw new HttpError(404, 'Voucher not found');
  const { rows: lines } = await pool.query(
    `SELECT vl.*, l.name AS ledger_name FROM voucher_lines vl
       JOIN ledgers l ON l.id = vl.ledger_id WHERE voucher_id = $1 ORDER BY line_no`,
    [req.params.id]
  );
  res.json({ voucher: v[0], lines });
});
