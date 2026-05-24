import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../config/db';
import { signToken } from '../middleware/auth';
import { HttpError } from '../middleware/error';
import { audit } from '../middleware/audit';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const { rows } = await pool.query(
    `SELECT id, email, name, password_hash, is_active
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [email]
  );
  const user = rows[0];
  if (!user || !user.is_active) throw new HttpError(401, 'Invalid credentials');
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) throw new HttpError(401, 'Invalid credentials');

  const { rows: companies } = await pool.query(
    `SELECT DISTINCT company_id FROM user_company_roles WHERE user_id = $1`,
    [user.id]
  );
  const companyIds: string[] = companies.map((c: any) => c.company_id);

  const token = signToken({ sub: user.id, email: user.email, companies: companyIds });
  await audit(req, 'login', 'user', user.id, null, { email });

  res.json({
    token,
    user: { id: user.id, email: user.email, name: user.name },
    companies: companyIds,
  });
});

authRouter.get('/me', async (req, res) => {
  // Lightweight self-check; real impl would re-verify token; kept simple here.
  const header = req.headers.authorization;
  if (!header) throw new HttpError(401, 'Missing token');
  res.json({ ok: true });
});
