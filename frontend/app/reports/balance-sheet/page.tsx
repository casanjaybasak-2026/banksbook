'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, inr, session } from '@/lib/api';

interface Item { name: string; amount: number; }
interface G { label: string; items: Item[]; total: number; }
interface Resp {
  liabilities: { equity: G; ncl: G; cl: G };
  assets: { nca: G; ca: G };
  totals: { total_equity_and_liabilities: number; total_assets: number; variance: number };
}

export default function BS() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => {
    if (!session.fyId) return;
    api.get('/api/reports/balance-sheet', { params: { fy_id: session.fyId } })
      .then((r) => setD(r.data));
  }, []);

  if (!d) return <AppShell><div className="muted">Loading…</div></AppShell>;

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Balance Sheet (Schedule III)</h1>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card p-4">
            <div className="font-semibold mb-2">Equity & Liabilities</div>
            <Section title="Shareholders' Funds"     g={d.liabilities.equity} />
            <Section title="Non-Current Liabilities" g={d.liabilities.ncl} />
            <Section title="Current Liabilities"     g={d.liabilities.cl} />
            <Total v={d.totals.total_equity_and_liabilities} />
          </div>
          <div className="card p-4">
            <div className="font-semibold mb-2">Assets</div>
            <Section title="Non-Current Assets" g={d.assets.nca} />
            <Section title="Current Assets"     g={d.assets.ca} />
            <Total v={d.totals.total_assets} />
          </div>
        </div>
        {Math.abs(d.totals.variance) > 0.01 && (
          <div className="card p-3 text-amber-700">
            Note: Books are out of balance by ₹ {inr(d.totals.variance)}.
            Run reconciliation to identify suspense entries.
          </div>
        )}
      </div>
    </AppShell>
  );
}

function Section({ title, g }: { title: string; g: G }) {
  return (
    <div className="mb-3">
      <div className="text-sm font-semibold mb-1">{title}</div>
      {g.items.map((i, k) => (
        <div key={k} className="flex justify-between text-sm ml-2">
          <span className="muted">{i.name}</span>
          <span className="tabular-nums">{inr(i.amount)}</span>
        </div>
      ))}
      <div className="flex justify-between text-sm mt-1 border-t pt-1" style={{ borderColor: 'rgb(var(--border))' }}>
        <span className="font-medium">Subtotal</span>
        <span className="tabular-nums font-medium">{inr(g.total)}</span>
      </div>
    </div>
  );
}
function Total({ v }: { v: number }) {
  return (
    <div className="flex justify-between border-t-2 pt-2 mt-2 font-bold" style={{ borderColor: 'rgb(var(--border))' }}>
      <span>Total</span><span className="tabular-nums">{inr(v)}</span>
    </div>
  );
}
