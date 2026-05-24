'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ReportToolbar } from '@/components/ReportToolbar';
import { api, inr, session } from '@/lib/api';

interface Row {
  ledger_code: string; ledger_name: string; group_name: string;
  nature: string; debit: number; credit: number;
}
interface Resp { rows: Row[]; totals: { debit: number; credit: number } }

export default function TrialBalance() {
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!session.fyId) return;
    api.get('/api/reports/trial-balance', { params: { fy_id: session.fyId } })
      .then((r) => setData(r.data))
      .catch((e) => setErr(e?.response?.data?.error || e.message));
  }, []);

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">Trial Balance</h1>
            <p className="text-sm muted">As of {new Date().toLocaleDateString('en-IN')}</p>
          </div>
          <ReportToolbar basename="trial-balance" />
        </div>
        {err && <div className="card p-3 text-red-600">{err}</div>}
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th><th>Ledger</th><th>Group</th>
                <th className="text-right">Debit</th><th className="text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((r) => (
                <tr key={r.ledger_code}>
                  <td className="font-mono text-xs">{r.ledger_code}</td>
                  <td className="font-medium">{r.ledger_name}</td>
                  <td>{r.group_name}</td>
                  <td className="text-right tabular-nums">{r.debit > 0 ? inr(r.debit) : ''}</td>
                  <td className="text-right tabular-nums">{r.credit > 0 ? inr(r.credit) : ''}</td>
                </tr>
              ))}
              {data && (
                <tr className="font-semibold">
                  <td colSpan={3} className="text-right">Total</td>
                  <td className="text-right tabular-nums">{inr(data.totals.debit)}</td>
                  <td className="text-right tabular-nums">{inr(data.totals.credit)}</td>
                </tr>
              )}
              {!data && <tr><td colSpan={5} className="muted py-6 text-center">Loading…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
