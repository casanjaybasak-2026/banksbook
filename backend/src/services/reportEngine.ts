/**
 * Report engine — Trial Balance, P&L, Balance Sheet, Cash Flow, Fund Flow.
 *
 * All reports are computed at request time from voucher_lines + ledgers + groups.
 * For lakhs of transactions, materialise into a closing-balance table and
 * refresh it incrementally; the SQL here is straightforward to convert into
 * a materialised view when needed.
 */
import type { PoolClient } from 'pg';
import { pool } from '../config/db';

export interface TrialBalanceRow {
  ledger_id: string;
  ledger_code: string;
  ledger_name: string;
  group_name: string;
  nature: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  schedule3_bucket: string | null;
  debit: number;
  credit: number;
}

export async function trialBalance(
  companyId: string,
  fyId: string,
  asOf?: string
): Promise<{ rows: TrialBalanceRow[]; totals: { debit: number; credit: number } }> {
  const dateFilter = asOf ? `AND v.voucher_date <= $3::date` : ``;
  const params: any[] = [companyId, fyId];
  if (asOf) params.push(asOf);

  const sql = `
    WITH movement AS (
      SELECT vl.ledger_id,
             SUM(CASE WHEN vl.dc='D' THEN vl.amount ELSE 0 END) AS dr,
             SUM(CASE WHEN vl.dc='C' THEN vl.amount ELSE 0 END) AS cr
        FROM voucher_lines vl
        JOIN vouchers v ON v.id = vl.voucher_id
       WHERE v.company_id = $1 AND v.fy_id = $2 AND v.is_posted = TRUE ${dateFilter}
       GROUP BY vl.ledger_id
    )
    SELECT l.id AS ledger_id, l.code AS ledger_code, l.name AS ledger_name,
           g.name AS group_name, g.nature, g.schedule3_bucket,
           CASE WHEN l.opening_dc='D' THEN COALESCE(l.opening_balance,0) ELSE 0 END
             + COALESCE(m.dr,0) AS debit_total,
           CASE WHEN l.opening_dc='C' THEN COALESCE(l.opening_balance,0) ELSE 0 END
             + COALESCE(m.cr,0) AS credit_total
      FROM ledgers l
      JOIN ledger_groups g ON g.id = l.group_id
      LEFT JOIN movement m ON m.ledger_id = l.id
     WHERE l.company_id = $1
     ORDER BY g.code, l.name`;

  const { rows } = await pool.query(sql, params);

  // Net each row: only the surplus side appears in TB
  const out: TrialBalanceRow[] = rows.map((r: any) => {
    const dr = Number(r.debit_total);
    const cr = Number(r.credit_total);
    const net = dr - cr;
    return {
      ledger_id: r.ledger_id,
      ledger_code: r.ledger_code,
      ledger_name: r.ledger_name,
      group_name: r.group_name,
      nature: r.nature,
      schedule3_bucket: r.schedule3_bucket,
      debit: net > 0 ? Number(net.toFixed(2)) : 0,
      credit: net < 0 ? Number((-net).toFixed(2)) : 0,
    };
  }).filter((r) => r.debit !== 0 || r.credit !== 0);

  const totals = out.reduce(
    (a, r) => ({ debit: a.debit + r.debit, credit: a.credit + r.credit }),
    { debit: 0, credit: 0 }
  );
  totals.debit = Number(totals.debit.toFixed(2));
  totals.credit = Number(totals.credit.toFixed(2));
  return { rows: out, totals };
}

/** Profit & Loss — grouped by Schedule III buckets. */
export async function profitAndLoss(companyId: string, fyId: string) {
  const tb = await trialBalance(companyId, fyId);

  const groups = {
    revenue: { label: 'Revenue from Operations', bucket: 'PL_REV', items: [] as any[], total: 0 },
    other_income: { label: 'Other Income', bucket: 'PL_OI', items: [] as any[], total: 0 },
    cogs: { label: 'Cost of Materials / Purchases', bucket: 'PL_DE', items: [] as any[], total: 0 },
    employee: { label: 'Employee Benefits Expense', bucket: 'PL_IE', items: [] as any[], total: 0 },
    finance: { label: 'Finance Costs', bucket: 'PL_FC', items: [] as any[], total: 0 },
    depreciation: { label: 'Depreciation & Amortisation', bucket: 'PL_DEP', items: [] as any[], total: 0 },
    other_exp: { label: 'Other Expenses', bucket: 'PL_IE', items: [] as any[], total: 0 },
  };

  for (const r of tb.rows) {
    if (r.nature === 'income') {
      const bucket = r.schedule3_bucket === 'PL_OI' ? groups.other_income : groups.revenue;
      const amt = r.credit - r.debit;
      bucket.items.push({ name: r.ledger_name, amount: amt });
      bucket.total += amt;
    } else if (r.nature === 'expense') {
      const amt = r.debit - r.credit;
      const bucket =
        r.schedule3_bucket === 'PL_DE' ? groups.cogs :
        r.schedule3_bucket === 'PL_FC' ? groups.finance :
        r.schedule3_bucket === 'PL_DEP' ? groups.depreciation :
        /salary|wages|employee/i.test(r.ledger_name) ? groups.employee :
        groups.other_exp;
      bucket.items.push({ name: r.ledger_name, amount: amt });
      bucket.total += amt;
    }
  }

  const total_income = groups.revenue.total + groups.other_income.total;
  const total_expense =
    groups.cogs.total + groups.employee.total + groups.finance.total
    + groups.depreciation.total + groups.other_exp.total;
  const profit_before_tax = total_income - total_expense;

  const round = (o: any) => {
    o.total = Number(o.total.toFixed(2));
    o.items = o.items.map((i: any) => ({ ...i, amount: Number(i.amount.toFixed(2)) }));
    return o;
  };

  return {
    groups: {
      revenue: round(groups.revenue),
      other_income: round(groups.other_income),
      cogs: round(groups.cogs),
      employee: round(groups.employee),
      finance: round(groups.finance),
      depreciation: round(groups.depreciation),
      other_exp: round(groups.other_exp),
    },
    totals: {
      total_income: Number(total_income.toFixed(2)),
      total_expense: Number(total_expense.toFixed(2)),
      profit_before_tax: Number(profit_before_tax.toFixed(2)),
    },
  };
}

/** Balance Sheet — Schedule III vertical format (Equity & Liabilities | Assets). */
export async function balanceSheet(companyId: string, fyId: string) {
  const tb = await trialBalance(companyId, fyId);
  const pl = await profitAndLoss(companyId, fyId);

  const liabilities = {
    equity: { label: 'Shareholders\' Funds', items: [] as any[], total: 0 },
    ncl: { label: 'Non-Current Liabilities', items: [] as any[], total: 0 },
    cl: { label: 'Current Liabilities', items: [] as any[], total: 0 },
  };
  const assets = {
    nca: { label: 'Non-Current Assets', items: [] as any[], total: 0 },
    ca: { label: 'Current Assets', items: [] as any[], total: 0 },
  };

  for (const r of tb.rows) {
    if (r.nature === 'income' || r.nature === 'expense') continue;
    const bal = r.credit - r.debit; // liabilities/equity positive, assets negative when credit
    const isLiabSide = r.nature === 'liability' || r.nature === 'equity';
    const amount = Math.abs(isLiabSide ? bal : -bal);
    if (amount === 0) continue;
    const item = { name: r.ledger_name, amount };
    if (isLiabSide) {
      const tgt =
        r.schedule3_bucket === 'BS_EQUITY' ? liabilities.equity :
        r.schedule3_bucket === 'BS_NCL' ? liabilities.ncl : liabilities.cl;
      tgt.items.push(item);
      tgt.total += amount;
    } else {
      const tgt = r.schedule3_bucket === 'BS_NCA' ? assets.nca : assets.ca;
      tgt.items.push(item);
      tgt.total += amount;
    }
  }

  // Add P&L surplus/deficit to Reserves & Surplus
  const pnl = pl.totals.profit_before_tax;
  liabilities.equity.items.push({ name: 'Profit & Loss A/c (Current Period)', amount: pnl });
  liabilities.equity.total += pnl;

  const total_liab = liabilities.equity.total + liabilities.ncl.total + liabilities.cl.total;
  const total_assets = assets.nca.total + assets.ca.total;
  const variance = Number((total_assets - total_liab).toFixed(2));

  const round = (o: any) => {
    o.total = Number(o.total.toFixed(2));
    o.items = o.items.map((i: any) => ({ ...i, amount: Number(i.amount.toFixed(2)) }));
    return o;
  };

  return {
    liabilities: { equity: round(liabilities.equity), ncl: round(liabilities.ncl), cl: round(liabilities.cl) },
    assets: { nca: round(assets.nca), ca: round(assets.ca) },
    totals: {
      total_equity_and_liabilities: Number(total_liab.toFixed(2)),
      total_assets: Number(total_assets.toFixed(2)),
      variance, // should be ~0 if books are tied
    },
  };
}

/** Cash Flow — indirect method (simplified). */
export async function cashFlow(companyId: string, fyId: string) {
  const pl = await profitAndLoss(companyId, fyId);
  const operating = pl.totals.profit_before_tax + pl.groups.depreciation.total + pl.groups.finance.total;

  // Investing & financing breakdown — naive: based on group nature.
  const { rows } = await pool.query(
    `WITH movement AS (
       SELECT vl.ledger_id,
              SUM(CASE WHEN vl.dc='D' THEN vl.amount ELSE -vl.amount END) AS net
         FROM voucher_lines vl
         JOIN vouchers v ON v.id = vl.voucher_id
        WHERE v.company_id=$1 AND v.fy_id=$2 AND v.is_posted=TRUE
        GROUP BY vl.ledger_id
     )
     SELECT g.code AS group_code, l.name AS ledger_name, m.net
       FROM movement m
       JOIN ledgers l ON l.id = m.ledger_id
       JOIN ledger_groups g ON g.id = l.group_id
      WHERE g.code IN ('FIXED_ASSETS','LT_BORROW','SHARE_CAP','INVESTMENTS')`,
    [companyId, fyId]
  );

  let investing = 0, financing = 0;
  const investingItems: any[] = [];
  const financingItems: any[] = [];
  for (const r of rows) {
    const net = Number(r.net);
    if (r.group_code === 'FIXED_ASSETS' || r.group_code === 'INVESTMENTS') {
      investing -= net; // outflow if asset increases
      investingItems.push({ name: r.ledger_name, amount: -net });
    } else {
      financing += net;
      financingItems.push({ name: r.ledger_name, amount: net });
    }
  }

  return {
    operating: { label: 'Cash from Operating Activities', amount: Number(operating.toFixed(2)) },
    investing: { label: 'Cash from Investing Activities', amount: Number(investing.toFixed(2)), items: investingItems },
    financing: { label: 'Cash from Financing Activities', amount: Number(financing.toFixed(2)), items: financingItems },
    net_change: Number((operating + investing + financing).toFixed(2)),
  };
}

/** Fund Flow — sources vs applications of funds. */
export async function fundFlow(companyId: string, fyId: string) {
  const cf = await cashFlow(companyId, fyId);
  const sources = [
    { name: 'Cash from Operations', amount: cf.operating.amount > 0 ? cf.operating.amount : 0 },
    { name: 'Increase in Borrowings', amount: cf.financing.amount > 0 ? cf.financing.amount : 0 },
  ].filter(s => s.amount > 0);
  const applications = [
    { name: 'Purchase of Fixed Assets / Investments', amount: cf.investing.amount < 0 ? -cf.investing.amount : 0 },
    { name: 'Repayment of Borrowings', amount: cf.financing.amount < 0 ? -cf.financing.amount : 0 },
  ].filter(a => a.amount > 0);
  return { sources, applications, net_change_in_working_capital: cf.net_change };
}

/** Ledger drill-down. */
export async function ledgerStatement(companyId: string, fyId: string, ledgerId: string, client?: PoolClient) {
  const ex = client || pool;
  const { rows } = await ex.query(
    `SELECT v.voucher_no, v.voucher_date, v.voucher_type, vl.dc, vl.amount, vl.narration
       FROM voucher_lines vl
       JOIN vouchers v ON v.id = vl.voucher_id
      WHERE vl.ledger_id = $1 AND v.company_id = $2 AND v.fy_id = $3 AND v.is_posted = TRUE
      ORDER BY v.voucher_date, v.voucher_no`,
    [ledgerId, companyId, fyId]
  );
  let running = 0;
  const lines = rows.map((r: any) => {
    const sign = r.dc === 'D' ? 1 : -1;
    running += sign * Number(r.amount);
    return { ...r, amount: Number(r.amount), running_balance: Number(running.toFixed(2)) };
  });
  return { lines, closing_balance: Number(running.toFixed(2)) };
}
