'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api } from '@/lib/api';

interface Run { id: string; kind: string; created_at: string; summary: any; }

const KINDS = [
  { v: 'bank',   l: 'Bank vs Books' },
  { v: 'gst_2a', l: 'GSTR-2A vs Purchases' },
  { v: 'gst_2b', l: 'GSTR-2B vs Purchases' },
  { v: '26as',   l: 'Form 26AS vs Books' },
  { v: 'tds',    l: 'TDS Reconciliation' },
];

export default function Recon() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const { data } = await api.get('/api/reconciliation/runs');
    setRuns(data.runs || []);
  }
  useEffect(() => { load(); }, []);

  async function run(kind: string) {
    setBusy(kind);
    try {
      await api.post('/api/reconciliation/run', { kind });
      await load();
    } finally { setBusy(null); }
  }

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Reconciliation</h1>
        <p className="muted text-sm">Match books against external sources. Each run produces a detailed item list.</p>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {KINDS.map((k) => (
            <button key={k.v} className="btn-primary justify-center"
              disabled={busy === k.v} onClick={() => run(k.v)}>
              {busy === k.v ? 'Running…' : k.l}
            </button>
          ))}
        </div>

        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr><th>Run</th><th>Kind</th><th>Summary</th></tr>
            </thead>
            <tbody>
              {runs.length === 0 && <tr><td colSpan={3} className="muted py-6 text-center">No runs.</td></tr>}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="text-xs muted">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="font-medium">{r.kind}</td>
                  <td><pre className="text-xs whitespace-pre-wrap">{JSON.stringify(r.summary)}</pre></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
