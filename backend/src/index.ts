import 'dotenv/config';
import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { errorHandler } from './middleware/error';
import { authRouter } from './routes/auth';
import { companiesRouter } from './routes/companies';
import { ledgersRouter } from './routes/ledgers';
import { uploadsRouter } from './routes/uploads';
import { transactionsRouter } from './routes/transactions';
import { vouchersRouter } from './routes/vouchers';
import { reportsRouter } from './routes/reports';
import { reconciliationRouter } from './routes/reconciliation';
import { exportsRouter } from './routes/exports';
import { dashboardRouter } from './routes/dashboard';
import { bootstrap } from './bootstrap';
import { pool } from './config/db';

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('tiny'));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'banksbook-backend', db: 'ok' });
  } catch (e: any) {
    res.status(503).json({ status: 'degraded', db: 'down', error: e.message });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/companies', companiesRouter);
app.use('/api/ledgers', ledgersRouter);
app.use('/api/uploads', uploadsRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/vouchers', vouchersRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/reconciliation', reconciliationRouter);
app.use('/api/exports', exportsRouter);
app.use('/api/dashboard', dashboardRouter);

app.use(errorHandler);

(async () => {
  try {
    await bootstrap();
    app.listen(PORT, () => {
      // eslint-disable-next-line no-console
      console.log(`[banksbook-backend] listening on :${PORT}`);
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[banksbook-backend] failed to start:', e);
    process.exit(1);
  }
})();
