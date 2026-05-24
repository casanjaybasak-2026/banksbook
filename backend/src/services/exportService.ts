import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Builder } from 'xml2js';
import type { Response } from 'express';
import { pool } from '../config/db';
import { trialBalance, profitAndLoss, balanceSheet } from './reportEngine';

// ---------- Excel ----------

export async function exportTrialBalanceExcel(companyId: string, fyId: string, res: Response) {
  const tb = await trialBalance(companyId, fyId);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BanksBook';
  const ws = wb.addWorksheet('Trial Balance');
  ws.columns = [
    { header: 'Code', key: 'code', width: 14 },
    { header: 'Ledger', key: 'name', width: 40 },
    { header: 'Group', key: 'group', width: 28 },
    { header: 'Debit',  key: 'debit',  width: 16, style: { numFmt: '#,##0.00' } },
    { header: 'Credit', key: 'credit', width: 16, style: { numFmt: '#,##0.00' } },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of tb.rows) {
    ws.addRow({ code: r.ledger_code, name: r.ledger_name, group: r.group_name,
                debit: r.debit, credit: r.credit });
  }
  ws.addRow({});
  const tot = ws.addRow({ name: 'Total', debit: tb.totals.debit, credit: tb.totals.credit });
  tot.font = { bold: true };

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="trial-balance.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}

// ---------- PDF ----------

export async function exportTrialBalancePdf(companyId: string, fyId: string, res: Response) {
  const tb = await trialBalance(companyId, fyId);
  const { rows: c } = await pool.query(`SELECT name FROM companies WHERE id = $1`, [companyId]);
  const companyName = c[0]?.name || '';

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="trial-balance.pdf"');

  const doc = new PDFDocument({ size: 'A4', margin: 36 });
  doc.pipe(res);
  doc.fontSize(16).text(companyName, { align: 'center' });
  doc.fontSize(12).text('Trial Balance', { align: 'center' });
  doc.moveDown();
  doc.fontSize(10);

  const colX = [40, 100, 320, 420, 510];
  doc.font('Helvetica-Bold');
  doc.text('Code', colX[0], doc.y);
  doc.text('Ledger', colX[1], doc.y - 12);
  doc.text('Group', colX[2], doc.y - 12);
  doc.text('Debit', colX[3], doc.y - 12, { width: 80, align: 'right' });
  doc.text('Credit', colX[4], doc.y - 12, { width: 70, align: 'right' });
  doc.font('Helvetica');
  doc.moveDown(0.4);

  for (const r of tb.rows) {
    const y = doc.y;
    doc.text(r.ledger_code, colX[0], y);
    doc.text(r.ledger_name.slice(0, 40), colX[1], y);
    doc.text((r.group_name || '').slice(0, 22), colX[2], y);
    doc.text(r.debit.toFixed(2),  colX[3], y, { width: 80, align: 'right' });
    doc.text(r.credit.toFixed(2), colX[4], y, { width: 70, align: 'right' });
    doc.moveDown(0.2);
  }
  doc.moveDown();
  doc.font('Helvetica-Bold');
  doc.text(`Total  Dr: ${tb.totals.debit.toFixed(2)}    Cr: ${tb.totals.credit.toFixed(2)}`, { align: 'right' });
  doc.end();
}

// ---------- Tally XML ----------

export async function exportTallyXml(companyId: string, fyId: string, res: Response) {
  const { rows: vouchers } = await pool.query(
    `SELECT v.id, v.voucher_no, v.voucher_type, v.voucher_date, v.narration
       FROM vouchers v
      WHERE v.company_id = $1 AND v.fy_id = $2 AND v.is_posted = TRUE
      ORDER BY v.voucher_date`,
    [companyId, fyId]
  );
  const { rows: lines } = await pool.query(
    `SELECT vl.voucher_id, vl.dc, vl.amount, l.name AS ledger_name
       FROM voucher_lines vl JOIN ledgers l ON l.id = vl.ledger_id
      WHERE vl.voucher_id = ANY($1::uuid[])`,
    [vouchers.map((v: any) => v.id)]
  );
  const linesByVoucher: Record<string, any[]> = {};
  for (const l of lines) (linesByVoucher[l.voucher_id] ||= []).push(l);

  const envelope = {
    ENVELOPE: {
      HEADER: { TALLYREQUEST: 'Import Data' },
      BODY: {
        IMPORTDATA: {
          REQUESTDESC: { REPORTNAME: 'Vouchers' },
          REQUESTDATA: {
            TALLYMESSAGE: vouchers.map((v: any) => ({
              VOUCHER: {
                $: { VCHTYPE: v.voucher_type, ACTION: 'Create' },
                DATE: v.voucher_date.toISOString().slice(0, 10).replace(/-/g, ''),
                VOUCHERTYPENAME: v.voucher_type,
                VOUCHERNUMBER: v.voucher_no,
                NARRATION: v.narration || '',
                'ALLLEDGERENTRIES.LIST': (linesByVoucher[v.id] || []).map((l: any) => ({
                  LEDGERNAME: l.ledger_name,
                  ISDEEMEDPOSITIVE: l.dc === 'D' ? 'Yes' : 'No',
                  AMOUNT: (l.dc === 'D' ? -1 : 1) * Number(l.amount),
                })),
              },
            })),
          },
        },
      },
    },
  };

  const xml = new Builder({ headless: false }).buildObject(envelope);
  res.setHeader('Content-Type', 'application/xml');
  res.setHeader('Content-Disposition', 'attachment; filename="vouchers.tally.xml"');
  res.send(xml);
}

// ---------- JSON / GST JSON ----------

export async function exportJson(companyId: string, fyId: string, res: Response) {
  const tb = await trialBalance(companyId, fyId);
  const pl = await profitAndLoss(companyId, fyId);
  const bs = await balanceSheet(companyId, fyId);
  res.json({ trial_balance: tb, profit_and_loss: pl, balance_sheet: bs });
}
