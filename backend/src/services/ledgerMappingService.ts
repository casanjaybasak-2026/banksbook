/**
 * Apply mapping rules + AI suggestions against unposted bank transactions.
 * Strategy:
 *   1. Try local rules (fast, deterministic, audit-friendly).
 *   2. If no rule matches OR confidence is low, call the AI service.
 *   3. Suspense: if final confidence < threshold, mark is_suspense=true.
 */
import axios from 'axios';
import { pool } from '../config/db';

const SUSPENSE_THRESHOLD = Number(process.env.SUSPENSE_THRESHOLD || 60);

export async function classifyAndPersist(companyId: string, uploadId: string): Promise<void> {
  const { rows: txns } = await pool.query(
    `SELECT id, description FROM bank_transactions
      WHERE company_id = $1 AND upload_id = $2
        AND suggested_ledger_id IS NULL`,
    [companyId, uploadId]
  );
  if (txns.length === 0) return;

  const { rows: rules } = await pool.query(
    `SELECT id, pattern_kind, pattern, ledger_id, priority, confidence
       FROM mapping_rules
      WHERE company_id = $1 OR company_id IS NULL
      ORDER BY priority`,
    [companyId]
  );

  // Bulk AI fallback — single round-trip
  const needsAi: Array<{ id: string; description: string }> = [];

  for (const t of txns) {
    const r = applyRules(t.description, rules);
    if (r) {
      await pool.query(
        `UPDATE bank_transactions
            SET suggested_ledger_id=$1, confidence=$2, is_suspense=$3
          WHERE id=$4`,
        [r.ledger_id, r.confidence, r.confidence < SUSPENSE_THRESHOLD, t.id]
      );
    } else {
      needsAi.push(t);
    }
  }

  if (needsAi.length > 0) {
    try {
      const aiUrl = process.env.AI_SERVICE_URL || 'http://ai-service:8000';
      const { data } = await axios.post(`${aiUrl}/classify/bulk`, {
        company_id: companyId,
        items: needsAi.map((t) => ({ id: t.id, narration: t.description })),
      }, { timeout: 60_000 });

      // Map AI labels to ledger ids by name match
      const { rows: ledgers } = await pool.query(
        `SELECT id, name FROM ledgers WHERE company_id = $1`, [companyId]);

      for (const r of (data.results || [])) {
        const target = bestLedgerMatch(r.suggested_ledger, ledgers);
        if (target) {
          await pool.query(
            `UPDATE bank_transactions
                SET suggested_ledger_id=$1, detected_party=$2, detected_gstin=$3,
                    detected_pan=$4, detected_upi=$5, confidence=$6, is_suspense=$7
              WHERE id=$8`,
            [target.id, r.party || null, r.gstin || null, r.pan || null,
             r.upi || null, r.confidence ?? 50,
             (r.confidence ?? 50) < SUSPENSE_THRESHOLD, r.id]
          );
        } else {
          // No matching ledger — push to suspense
          const { rows: susp } = await pool.query(
            `SELECT id FROM ledgers WHERE company_id = $1 AND code = 'SUSPENSE-001'`,
            [companyId]);
          if (susp[0]) {
            await pool.query(
              `UPDATE bank_transactions SET suggested_ledger_id=$1, is_suspense=TRUE,
                      confidence=20 WHERE id=$2`,
              [susp[0].id, r.id]);
          }
        }
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[ledgerMapping] AI service failed', (e as Error).message);
    }
  }
}

interface Rule { id: string; pattern_kind: string; pattern: string; ledger_id: string; priority: number; confidence: string | number; }

function applyRules(description: string, rules: Rule[]): { ledger_id: string; confidence: number } | null {
  const desc = (description || '').toUpperCase();
  for (const r of rules) {
    const pat = (r.pattern || '').toUpperCase();
    let matched = false;
    if (r.pattern_kind === 'contains') matched = desc.includes(pat);
    else if (r.pattern_kind === 'exact') matched = desc.trim() === pat;
    else if (r.pattern_kind === 'regex') {
      try { matched = new RegExp(r.pattern, 'i').test(description); } catch { matched = false; }
    }
    if (matched) return { ledger_id: r.ledger_id, confidence: Number(r.confidence) };
  }
  return null;
}

function bestLedgerMatch(name: string | undefined, ledgers: Array<{ id: string; name: string }>) {
  if (!name) return null;
  const target = name.toLowerCase();
  let best: { id: string; name: string } | null = null;
  let bestScore = 0;
  for (const l of ledgers) {
    const ln = l.name.toLowerCase();
    let score = 0;
    if (ln === target) score = 100;
    else if (ln.includes(target) || target.includes(ln)) score = 70;
    else {
      // crude token overlap
      const a = new Set(ln.split(/\s+/));
      const b = new Set(target.split(/\s+/));
      const inter = [...a].filter(x => b.has(x)).length;
      score = (inter * 100) / Math.max(a.size, b.size, 1);
    }
    if (score > bestScore) { bestScore = score; best = l; }
  }
  return bestScore >= 50 ? best : null;
}
