import bcrypt from 'bcryptjs';
import { pool } from './config/db';

/**
 * First-run bootstrap:
 *  - Wait for DB
 *  - Create the initial CA admin user (if none exists) using
 *    BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD env vars.
 */
export async function bootstrap(): Promise<void> {
  await waitForDb();

  const email = (process.env.BOOTSTRAP_ADMIN_EMAIL || 'admin@banksbook.local').toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'Admin@12345';
  const name = process.env.BOOTSTRAP_ADMIN_NAME || 'CA Admin';

  const { rows } = await pool.query('SELECT 1 FROM users LIMIT 1');
  if (rows.length > 0) return;

  const hash = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 10));
  const insert = await pool.query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
    [email, name, hash]
  );
  const userId = insert.rows[0].id as string;

  const { rows: companyRows } = await pool.query(
    `SELECT id FROM companies ORDER BY created_at LIMIT 1`
  );
  const { rows: roleRows } = await pool.query(
    `SELECT id FROM roles WHERE code = 'ca_admin' LIMIT 1`
  );

  if (companyRows.length && roleRows.length) {
    await pool.query(
      `INSERT INTO user_company_roles (user_id, company_id, role_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [userId, companyRows[0].id, roleRows[0].id]
    );
  }

  // eslint-disable-next-line no-console
  console.log(`[bootstrap] seeded admin user: ${email}`);
}

async function waitForDb(maxAttempts = 30): Promise<void> {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error('database not reachable');
}
