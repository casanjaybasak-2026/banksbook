import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { requireAuth } from '../middleware/auth';
import { audit } from '../middleware/audit';

export const companiesRouter = Router();
companiesRouter.use(requireAuth);

companiesRouter.get('/', async (req, res) => {
  const ids = req.auth!.companies;
  if (!ids.length) { res.json({ companies: [] }); return; }
  const { rows } = await pool.query(
    `SELECT id, name, legal_name, pan, gstin, business_type, base_currency
       FROM companies WHERE id = ANY($1::uuid[]) ORDER BY name`,
    [ids]
  );
  res.json({ companies: rows });
});

const createSchema = z.object({
  name: z.string().min(2),
  legal_name: z.string().optional(),
  pan: z.string().length(10).optional(),
  gstin: z.string().length(15).optional(),
  business_type: z.enum(['trading', 'manufacturing', 'service', 'mixed']).optional(),
  state_code: z.string().length(2).optional(),
});

companiesRouter.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO companies (name, legal_name, pan, gstin, business_type, state_code)
     VALUES ($1,$2,$3,$4,COALESCE($5,'mixed'),$6)
     RETURNING id, name, business_type`,
    [data.name, data.legal_name || null, data.pan || null, data.gstin || null, data.business_type || null, data.state_code || null]
  );
  await audit(req, 'create_company', 'companies', rows[0].id, null, data);
  res.status(201).json(rows[0]);
});

companiesRouter.get('/:id/financial-years', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, label, start_date, end_date, is_locked
       FROM financial_years WHERE company_id = $1 ORDER BY start_date DESC`,
    [req.params.id]
  );
  res.json({ financial_years: rows });
});
