import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { profitAndLoss, balanceSheet } from '../services/reportEngine';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requireCompany);

const q = z.object({ fy_id: z.string().uuid() });

dashboardRouter.get('/kpis', async (req, res) => {
  const { fy_id } = q.parse(req.query);
  const pl = await profitAndLoss(req.companyId!, fy_id);
  const bs = await balanceSheet(req.companyId!, fy_id);

  // Bank balance & cash on hand from current TB-aligned figures
  const { rows: cashBank } = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN vl.dc='D' THEN vl.amount ELSE -vl.amount END),0) AS bal
       FROM voucher_lines vl
       JOIN vouchers v ON v.id = vl.voucher_id
       JOIN ledgers l ON l.id = vl.ledger_id
      WHERE v.company_id=$1 AND v.fy_id=$2 AND (l.is_bank OR l.is_cash)`,
    [req.companyId, fy_id]
  );

  const { rows: pending } = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM bank_transactions WHERE company_id=$1 AND voucher_id IS NULL) AS unposted_bank,
       (SELECT COUNT(*) FROM bank_transactions WHERE company_id=$1 AND is_suspense=TRUE) AS suspense,
       (SELECT COUNT(*) FROM gst_invoices gi JOIN gst_returns gr ON gr.id=gi.gst_return_id
         WHERE gr.company_id=$1 AND COALESCE(gi.match_status,'unmatched')='unmatched') AS gst_unmatched,
       (SELECT COUNT(*) FROM tds_entries WHERE company_id=$1 AND matched_voucher IS NULL) AS tds_unmatched`,
    [req.companyId]
  );

  // Ratios
  const ca = bs.assets.ca.total, cl = bs.liabilities.cl.total;
  const equity = bs.liabilities.equity.total;
  const debt = bs.liabilities.ncl.total + bs.liabilities.cl.total;
  const ratios = {
    current_ratio: cl > 0 ? Number((ca / cl).toFixed(2)) : null,
    debt_to_equity: equity > 0 ? Number((debt / equity).toFixed(2)) : null,
    net_profit_margin: pl.totals.total_income > 0
      ? Number((pl.totals.profit_before_tax / pl.totals.total_income * 100).toFixed(2))
      : null,
  };

  res.json({
    headline: {
      revenue: pl.totals.total_income,
      expense: pl.totals.total_expense,
      profit_before_tax: pl.totals.profit_before_tax,
      total_assets: bs.totals.total_assets,
      total_liabilities: bs.totals.total_equity_and_liabilities,
      cash_and_bank: Number(cashBank[0].bal),
    },
    ratios,
    alerts: pending[0],
  });
});
