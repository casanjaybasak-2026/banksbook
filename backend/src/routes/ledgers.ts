import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { audit } from '../middleware/audit';

export const ledgersRouter = Router();
ledgersRouter.use(requireAuth, requireCompany);

ledgersRouter.get('/groups', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, code, name, parent_id, nature, schedule3_bucket
       FROM ledger_groups WHERE company_id = $1 ORDER BY code`,
    [req.companyId]
  );
  res.json({ groups: rows });
});

ledgersRouter.get('/', async (req, res) => {
  const q = (req.query.q as string) || '';
  const { rows } = await pool.query(
    `SELECT l.id, l.code, l.name, l.opening_balance, l.opening_dc, l.is_bank, l.is_cash,
            g.name AS group_name, g.nature, g.schedule3_bucket
       FROM ledgers l
       JOIN ledger_groups g ON g.id = l.group_id
      WHERE l.company_id = $1
        AND ($2 = '' OR l.name ILIKE '%' || $2 || '%' OR l.code ILIKE '%' || $2 || '%')
      ORDER BY l.name
      LIMIT 500`,
    [req.companyId, q]
  );
  res.json({ ledgers: rows });
});

const createSchema = z.object({
  group_id: z.string().uuid(),
  code: z.string().min(1),
  name: z.string().min(1),
  opening_balance: z.number().nonnegative().optional(),
  opening_dc: z.enum(['D', 'C']).optional(),
  gstin: z.string().length(15).optional(),
  pan: z.string().length(10).optional(),
  is_bank: z.boolean().optional(),
  is_cash: z.boolean().optional(),
});

ledgersRouter.post('/', async (req, res) => {
  const d = createSchema.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO ledgers (company_id, group_id, code, name, opening_balance, opening_dc, gstin, pan, is_bank, is_cash)
     VALUES ($1,$2,$3,$4,COALESCE($5,0),COALESCE($6,'D'),$7,$8,COALESCE($9,FALSE),COALESCE($10,FALSE))
     RETURNING id`,
    [req.companyId, d.group_id, d.code, d.name, d.opening_balance ?? 0, d.opening_dc ?? 'D',
     d.gstin || null, d.pan || null, d.is_bank ?? false, d.is_cash ?? false]
  );
  await audit(req, 'create_ledger', 'ledgers', rows[0].id, null, d);
  res.status(201).json({ id: rows[0].id });
});

/** Mapping rules — bulk fetch & teach. */
ledgersRouter.get('/mapping-rules', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, pattern_kind, pattern, ledger_id, priority, confidence
       FROM mapping_rules
      WHERE company_id = $1 OR company_id IS NULL
      ORDER BY priority, created_at`,
    [req.companyId]
  );
  res.json({ rules: rows });
});

const teachSchema = z.object({
  narration: z.string(),
  ledger_id: z.string().uuid(),
  pattern_kind: z.enum(['contains', 'regex', 'exact', 'vendor_gstin', 'upi_handle']).optional(),
});

ledgersRouter.post('/teach', async (req, res) => {
  const { narration, ledger_id, pattern_kind } = teachSchema.parse(req.body);
  const kind = pattern_kind || 'contains';
  // Use the first 4-word segment as a learnable pattern unless it's a regex.
  const pattern = kind === 'contains'
    ? narration.split(/\s+/).slice(0, 4).join(' ').toUpperCase()
    : narration;
  await pool.query(
    `INSERT INTO mapping_rules (company_id, pattern_kind, pattern, ledger_id, priority, confidence, learned_from)
     VALUES ($1,$2,$3,$4,30,90,$5)`,
    [req.companyId, kind, pattern, ledger_id, narration]
  );
  await pool.query(
    `INSERT INTO ai_training_samples (company_id, narration, correct_ledger)
     VALUES ($1, $2, $3)`,
    [req.companyId, narration, ledger_id]
  );
  await audit(req, 'teach_mapping', 'mapping_rules', null, null, { narration, ledger_id, kind });
  res.status(201).json({ ok: true, pattern });
});
