import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import axios from 'axios';
import FormData from 'form-data';
import { pool } from '../config/db';
import { requireAuth, requireCompany } from '../middleware/auth';
import { HttpError } from '../middleware/error';
import { audit } from '../middleware/audit';
import { classifyAndPersist } from '../services/ledgerMappingService';

export const uploadsRouter = Router();
uploadsRouter.use(requireAuth, requireCompany);

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/data/uploads';
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 50) * 1024 * 1024 },
});

const KIND_VALUES = ['bank_statement', 'invoice', 'gst_2a', 'gst_2b', '26as', 'tds', 'financials', 'other'];

uploadsRouter.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  const kind = (req.body.kind as string) || 'other';
  if (!KIND_VALUES.includes(kind)) throw new HttpError(400, `Invalid kind: ${kind}`);

  const buf = fs.readFileSync(req.file.path);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');

  // Duplicate detection
  const dup = await pool.query(
    `SELECT id, status FROM uploads WHERE company_id = $1 AND sha256 = $2 LIMIT 1`,
    [req.companyId, sha]
  );
  if (dup.rows.length) {
    fs.unlinkSync(req.file.path);
    res.status(200).json({ duplicate: true, upload: dup.rows[0] });
    return;
  }

  const ins = await pool.query(
    `INSERT INTO uploads (company_id, uploaded_by, file_name, mime_type, size_bytes, storage_path, sha256, kind, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'parsing') RETURNING id`,
    [req.companyId, req.auth!.sub, req.file.originalname, req.file.mimetype, req.file.size, req.file.path, sha, kind]
  );
  const uploadId = ins.rows[0].id as string;
  await audit(req, 'upload_file', 'uploads', uploadId, null, { kind, name: req.file.originalname });

  // Async parse — for the demo we run inline so the UI can show results immediately.
  parseUpload(uploadId, kind, req.file.path, req.companyId!).catch(async (e) => {
    // eslint-disable-next-line no-console
    console.error('[parseUpload] failed', e);
    await pool.query(`UPDATE uploads SET status='failed', error=$2 WHERE id=$1`, [uploadId, e.message]);
  });

  res.status(201).json({ id: uploadId, status: 'parsing' });
});

uploadsRouter.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, file_name, kind, status, size_bytes, created_at, parsed_summary, error
       FROM uploads WHERE company_id = $1 ORDER BY created_at DESC LIMIT 200`,
    [req.companyId]
  );
  res.json({ uploads: rows });
});

uploadsRouter.get('/:id', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM uploads WHERE id = $1 AND company_id = $2`,
    [req.params.id, req.companyId]
  );
  if (!rows.length) throw new HttpError(404, 'Upload not found');
  res.json(rows[0]);
});

async function parseUpload(uploadId: string, kind: string, filepath: string, companyId: string) {
  const aiUrl = process.env.AI_SERVICE_URL || 'http://ai-service:8000';
  const form = new FormData();
  form.append('file', fs.createReadStream(filepath));
  form.append('kind', kind);

  const route =
    kind === 'bank_statement' ? '/parse/bank-statement'
    : kind === 'invoice'      ? '/parse/invoice'
    : kind === 'gst_2a' || kind === 'gst_2b' ? '/parse/gst'
    : kind === '26as' || kind === 'tds' ? '/parse/tds'
    : '/parse/generic';

  const { data } = await axios.post(`${aiUrl}${route}`, form, {
    headers: form.getHeaders(),
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    timeout: 5 * 60 * 1000,
  });

  if (kind === 'bank_statement' && Array.isArray(data.transactions)) {
    await persistBankTransactions(companyId, uploadId, data.transactions);
    await classifyAndPersist(companyId, uploadId);
  }

  await pool.query(
    `UPDATE uploads SET status='parsed', parsed_summary=$2 WHERE id=$1`,
    [uploadId, JSON.stringify(data.summary || data)]
  );
}

async function persistBankTransactions(
  companyId: string,
  uploadId: string,
  txns: Array<Record<string, any>>
) {
  // Find a default bank account for this company; in a real flow the user
  // selects which account the statement belongs to before upload.
  const { rows: accs } = await pool.query(
    `SELECT id FROM bank_accounts WHERE company_id = $1 ORDER BY id LIMIT 1`,
    [companyId]
  );
  const bankAccountId = accs[0]?.id || null;

  for (const t of txns) {
    await pool.query(
      `INSERT INTO bank_transactions
        (company_id, bank_account_id, upload_id, txn_date, value_date,
         description, reference_no, debit, credit, balance, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        companyId, bankAccountId, uploadId,
        t.txn_date, t.value_date || null,
        t.description || '', t.reference_no || null,
        Number(t.debit || 0), Number(t.credit || 0), t.balance ?? null,
        JSON.stringify(t),
      ]
    );
  }
}
