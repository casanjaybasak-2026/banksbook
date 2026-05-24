'use client';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, inr } from '@/lib/api';

interface L {
  id: string; code: string; name: string; group_name: string; nature: string;
  schedule3_bucket: string | null; opening_balance: number; opening_dc: 'D' | 'C';
}

export default function Ledgers() {
  const [rows, setRows] = useState<L[]>([]);
  const [q, setQ] = useState('');

  async function load() {
    const { data } = await api.get('/api/ledgers', { params: { q } });
    setRows(data.ledgers || []);
  }
  useEffect(() => { load(); }, []);

  return (
    <AppShell>
      <div className="space-y-4">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold">Ledgers</h1>
            <p className="text-sm muted">Schedule III chart of accounts.</p>
          </div>
          <div className="flex gap-2">
            <input className="input max-w-xs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-primary" onClick={load}>Search</button>
          </div>
        </div>
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr><th>Code</th><th>Name</th><th>Group</th><th>Nature</th>
                  <th className="text-right">Opening</th><th>D/C</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs">{r.code}</td>
                  <td className="font-medium">{r.name}</td>
                  <td>{r.group_name}</td>
                  <td className="capitalize">{r.nature}</td>
                  <td className="text-right tabular-nums">{inr(r.opening_balance)}</td>
                  <td>{r.opening_dc}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={6} className="text-center muted py-6">No ledgers.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
