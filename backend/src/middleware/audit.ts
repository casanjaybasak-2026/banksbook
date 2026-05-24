import { pool } from '../config/db';
import type { Request } from 'express';

export async function audit(
  req: Request,
  action: string,
  entity: string,
  entityId: string | null,
  before?: unknown,
  after?: unknown
): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_logs (company_id, user_id, action, entity, entity_id,
                               before_state, after_state, ip, user_agent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        req.companyId || null,
        req.auth?.sub || null,
        action,
        entity,
        entityId,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
        (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null,
        req.headers['user-agent'] || null,
      ]
    );
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[audit] failed', e);
  }
}
