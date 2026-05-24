'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, inr, session } from '@/lib/api';

interface Txn {
  id: string; txn_date: string; description: string;
  debit: number; credit: number; balance: number | null;
  detected_party: string | null; detected_gstin: string | null;
  detected_pan: string | null; detected_upi: string | null;
  confidence: number | null; is_suspense: boolean; voucher_id: string | null;
  suggested_ledger_id: string | null; suggested_ledger_name: string | null;
}
interface Ledger { id: string; name: string; }

export default function Transactions() {
  const [filter, setFilter] = useState<'all' | 'unposted' | 'suspense' | 'posted'>('unposted');
  const [txns, setTxns] = useState<Txn[]>([]);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    const { data } = await api.get('/api/transactions/bank', { params: { status: filter } });
    setTxns(data.transactions || []);
  }
  async function loadLedgers() {
    const { data } = await api.get('/api/ledgers');
    setLedgers(data.ledgers || []);
  }
  useEffect(() => { refresh(); }, [filter]);
  useEffect(() => { loadLedgers(); }, []);

  async function post(t: Txn, ledgerId: string) {
    if (!session.fyId) return alert('Select a Financial Year first');
    setBusy(t.id);
    try {
      await api.post('/api/transactions/bank/post', {
        bank_txn_id: t.id, ledger_id: ledgerId, fy_id: session.fyId,
      });
      // Optimistic refresh
      await refresh();
    } catch (e: any) {
      alert(e?.response?.data?.error || e.message);
    } finally { setBusy(null); }
  }

  async function teach(t: Txn, ledgerId: string) {
    await api.post('/api/ledgers/teach', { narration: t.description, ledger_id: ledgerId });
  }

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">Bank Transactions</h1>
            <p className="text-sm muted">AI-suggested ledger mapping. Confirm to post a voucher.</p>
          </div>
          <div className="flex gap-2">
            {(['unposted', 'suspense', 'posted', 'all'] as const).map((k) => (
              <button key={k}
                className={filter === k ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setFilter(k)}>{k}</button>
            ))}
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th className="text-right">Debit</th>
                  <th className="text-right">Credit</th>
                  <th>AI suggestion</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {txns.length === 0 && (
                  <tr><td colSpan={6} className="text-center muted py-6">No transactions.</td></tr>
                )}
                {txns.map((t) => (
                  <tr key={t.id}>
                    <td className="whitespace-nowrap">{t.txn_date}</td>
                    <td>
                      <div className="font-medium">{t.description}</div>
                      <div className="text-xs muted flex flex-wrap gap-2">
                        {t.detected_party && <span>👤 {t.detected_party}</span>}
                        {t.detected_gstin && <span>GSTIN {t.detected_gstin}</span>}
                        {t.detected_upi && <span>UPI {t.detected_upi}</span>}
                        {t.is_suspense && <span className="text-amber-600">SUSPENSE</span>}
                      </div>
                    </td>
                    <td className="text-right tabular-nums">{Number(t.debit) > 0 ? inr(t.debit) : ''}</td>
                    <td className="text-right tabular-nums">{Number(t.credit) > 0 ? inr(t.credit) : ''}</td>
                    <td>
                      <select
                        className="input min-w-[14rem]"
                        defaultValue={t.suggested_ledger_id || ''}
                        onChange={(e) => (t.suggested_ledger_id = e.target.value)}
                      >
                        <option value="">— Select ledger —</option>
                        {ledgers.map((l) => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                      {t.confidence != null && (
                        <div className="text-xs muted mt-1">
                          confidence {Number(t.confidence).toFixed(0)}%
                        </div>
                      )}
                    </td>
                    <td className="space-x-2 whitespace-nowrap">
                      {!t.voucher_id ? (
                        <>
                          <button className="btn-primary" disabled={busy === t.id}
                            onClick={() => t.suggested_ledger_id && post(t, t.suggested_ledger_id)}>
                            Post
                          </button>
                          <button className="btn-secondary"
                            onClick={() => t.suggested_ledger_id && teach(t, t.suggested_ledger_id)}>
                            Teach
                          </button>
                        </>
                      ) : (
                        <span className="text-emerald-600 text-sm">posted</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
