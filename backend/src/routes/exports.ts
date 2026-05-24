import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireCompany } from '../middleware/auth';
import {
  exportTrialBalanceExcel, exportTrialBalancePdf,
  exportTallyXml, exportJson,
} from '../services/exportService';

export const exportsRouter = Router();
exportsRouter.use(requireAuth, requireCompany);

const q = z.object({ fy_id: z.string().uuid() });

exportsRouter.get('/trial-balance.xlsx', async (req, res) => {
  const { fy_id } = q.parse(req.query);
  await exportTrialBalanceExcel(req.companyId!, fy_id, res);
});

exportsRouter.get('/trial-balance.pdf', async (req, res) => {
  const { fy_id } = q.parse(req.query);
  await exportTrialBalancePdf(req.companyId!, fy_id, res);
});

exportsRouter.get('/vouchers.tally.xml', async (req, res) => {
  const { fy_id } = q.parse(req.query);
  await exportTallyXml(req.companyId!, fy_id, res);
});

exportsRouter.get('/all.json', async (req, res) => {
  const { fy_id } = q.parse(req.query);
  await exportJson(req.companyId!, fy_id, res);
});
