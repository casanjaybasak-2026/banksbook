'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, inr, session } from '@/lib/api';

interface Item { name: string; amount: number; }
interface Group { label: string; items: Item[]; total: number; }
interface Resp {
  groups: { revenue: Group; other_income: Group; cogs: Group; employee: Group;
            finance: Group; depreciation: Group; other_exp: Group; };
  totals: { total_income: number; total_expense: number; profit_before_tax: number; };
}

export default function PL() {
  const [d, setD] = useState<Resp | null>(null);
  useEffect(() => {
    if (!session.fyId) return;
    api.get('/api/reports/profit-and-loss', { params: { fy_id: session.fyId } })
      .then((r) => setD(r.data));
  }, []);

  if (!d) return <AppShell><div className="muted">Loading…</div></AppShell>;

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Profit & Loss Statement</h1>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card p-4">
            <Section title="I. Revenue from Operations" g={d.groups.revenue} />
            <Section title="II. Other Income"           g={d.groups.other_income} />
            <Total label="III. Total Income" v={d.totals.total_income} />
          </div>
          <div className="card p-4">
            <Section title="IV. Cost of Materials / Purchases" g={d.groups.cogs} />
            <Section title="V. Employee Benefits Expense"      g={d.groups.employee} />
            <Section title="VI. Finance Costs"                  g={d.groups.finance} />
            <Section title="VII. Depreciation & Amortisation"   g={d.groups.depreciation} />
            <Section title="VIII. Other Expenses"               g={d.groups.other_exp} />
            <Total label="IX. Total Expenses" v={d.totals.total_expense} />
          </div>
        </div>
        <div className="card p-4 flex items-center justify-between">
          <div className="text-lg font-semibold">Profit / (Loss) before Tax</div>
          <div className="text-xl font-bold tabular-nums">₹ {inr(d.totals.profit_before_tax)}</div>
        </div>
      </div>
    </AppShell>
  );
}

function Section({ title, g }: { title: string; g: Group }) {
  return (
    <div className="mb-3">
      <div className="text-sm font-semibold mb-1">{title}</div>
      {g.items.length === 0 && <div className="text-xs muted ml-2">—</div>}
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
function Total({ label, v }: { label: string; v: number }) {
  return (
    <div className="flex justify-between border-t pt-2 mt-2 font-semibold" style={{ borderColor: 'rgb(var(--border))' }}>
      <span>{label}</span>
      <span className="tabular-nums">{inr(v)}</span>
    </div>
  );
}
