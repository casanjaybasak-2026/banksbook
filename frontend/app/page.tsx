'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, inr, session } from '@/lib/api';
import { AlertTriangle, IndianRupee, TrendingUp, Wallet } from 'lucide-react';

interface Kpi {
  headline: {
    revenue: number; expense: number; profit_before_tax: number;
    total_assets: number; total_liabilities: number; cash_and_bank: number;
  };
  ratios: {
    current_ratio: number | null; debt_to_equity: number | null; net_profit_margin: number | null;
  };
  alerts: {
    unposted_bank: number; suspense: number; gst_unmatched: number; tds_unmatched: number;
  };
}

export default function Dashboard() {
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const fy = session.fyId;
    if (!fy) return;
    api.get('/api/dashboard/kpis', { params: { fy_id: fy } })
      .then((r) => setKpi(r.data))
      .catch((e) => setErr(e?.response?.data?.error || e?.message));
  }, []);

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm muted">Live KPIs for the selected company & financial year.</p>
        </div>

        {err && <div className="card p-3 text-red-600">{err}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Kpi title="Revenue"
            value={kpi ? `₹ ${inr(kpi.headline.revenue)}` : '—'}
            icon={<TrendingUp size={18} />} />
          <Kpi title="Profit before Tax"
            value={kpi ? `₹ ${inr(kpi.headline.profit_before_tax)}` : '—'}
            icon={<IndianRupee size={18} />} />
          <Kpi title="Cash & Bank"
            value={kpi ? `₹ ${inr(kpi.headline.cash_and_bank)}` : '—'}
            icon={<Wallet size={18} />} />
          <Kpi title="Total Assets"
            value={kpi ? `₹ ${inr(kpi.headline.total_assets)}` : '—'}
            icon={<TrendingUp size={18} />} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="card p-4">
            <div className="text-sm font-medium mb-2">Ratios</div>
            <div className="space-y-1 text-sm">
              <Row k="Current Ratio" v={kpi?.ratios.current_ratio ?? '—'} />
              <Row k="Debt / Equity"  v={kpi?.ratios.debt_to_equity ?? '—'} />
              <Row k="Net Profit Margin" v={kpi?.ratios.net_profit_margin ? `${kpi.ratios.net_profit_margin}%` : '—'} />
            </div>
          </div>

          <div className="card p-4 lg:col-span-2">
            <div className="text-sm font-medium mb-2 flex items-center gap-2">
              <AlertTriangle size={16} /> Pending actions
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <Alert label="Unposted bank txns" v={kpi?.alerts.unposted_bank ?? 0} />
              <Alert label="Suspense items"     v={kpi?.alerts.suspense ?? 0} />
              <Alert label="GST 2A/2B unmatched" v={kpi?.alerts.gst_unmatched ?? 0} />
              <Alert label="TDS / 26AS unmatched" v={kpi?.alerts.tds_unmatched ?? 0} />
            </div>
          </div>
        </div>

        <div className="card p-4">
          <div className="text-sm font-medium mb-2">Quick start</div>
          <ol className="list-decimal list-inside text-sm space-y-1">
            <li>Go to <b>Upload</b> and drop a bank statement (PDF / CSV / XLSX).</li>
            <li>Open <b>Bank Txns</b> to review AI-suggested ledger mappings.</li>
            <li>Post the entries — vouchers are created automatically.</li>
            <li>Generate <b>Trial Balance</b>, <b>P&L</b> and <b>Balance Sheet</b> instantly.</li>
            <li>Export to <b>Excel / PDF / Tally XML</b> from the report toolbars.</li>
          </ol>
        </div>
      </div>
    </AppShell>
  );
}

function Kpi({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between text-xs muted">
        <span>{title}</span><span>{icon}</span>
      </div>
      <div className="text-xl font-semibold mt-1 tabular-nums">{value}</div>
    </div>
  );
}
function Row({ k, v }: { k: string; v: number | string }) {
  return (
    <div className="flex justify-between"><span className="muted">{k}</span><span className="tabular-nums">{v}</span></div>
  );
}
function Alert({ label, v }: { label: string; v: number }) {
  return (
    <div className="card p-3" style={{ background: 'transparent' }}>
      <div className="text-xs muted">{label}</div>
      <div className={`text-xl font-semibold ${v > 0 ? 'text-amber-600' : ''}`}>{v}</div>
    </div>
  );
}
