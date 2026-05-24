import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireCompany } from '../middleware/auth';
import { HttpError } from '../middleware/error';
import {
  trialBalance, profitAndLoss, balanceSheet,
  cashFlow, fundFlow, ledgerStatement,
} from '../services/reportEngine';

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireCompany);

const fySchema = z.object({ fy_id: z.string().uuid(), as_of: z.string().optional() });

reportsRouter.get('/trial-balance', async (req, res) => {
  const { fy_id, as_of } = fySchema.parse(req.query);
  res.json(await trialBalance(req.companyId!, fy_id, as_of));
});

reportsRouter.get('/profit-and-loss', async (req, res) => {
  const { fy_id } = fySchema.parse(req.query);
  res.json(await profitAndLoss(req.companyId!, fy_id));
});

reportsRouter.get('/balance-sheet', async (req, res) => {
  const { fy_id } = fySchema.parse(req.query);
  res.json(await balanceSheet(req.companyId!, fy_id));
});

reportsRouter.get('/cash-flow', async (req, res) => {
  const { fy_id } = fySchema.parse(req.query);
  res.json(await cashFlow(req.companyId!, fy_id));
});

reportsRouter.get('/fund-flow', async (req, res) => {
  const { fy_id } = fySchema.parse(req.query);
  res.json(await fundFlow(req.companyId!, fy_id));
});

reportsRouter.get('/ledger/:id', async (req, res) => {
  const fy_id = req.query.fy_id as string;
  if (!fy_id) throw new HttpError(400, 'fy_id required');
  res.json(await ledgerStatement(req.companyId!, fy_id, req.params.id));
});
