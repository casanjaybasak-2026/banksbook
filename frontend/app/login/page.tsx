'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, session } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@banksbook.local');
  const [password, setPassword] = useState('Admin@12345');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const { data } = await api.post('/api/auth/login', { email, password });
      session.setToken(data.token);
      if (data.companies?.[0]) session.setCompany(data.companies[0]);
      router.push('/');
    } catch (e: any) {
      setErr(e?.response?.data?.error || e?.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <form onSubmit={submit} className="card p-6 w-full max-w-sm space-y-4">
        <div>
          <div className="text-2xl font-bold tracking-tight">BanksBook</div>
          <div className="text-sm muted">Sign in to your CA workspace</div>
        </div>
        <div>
          <label className="block text-xs muted mb-1">Email</label>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="block text-xs muted mb-1">Password</label>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {err && <div className="text-sm text-red-600">{err}</div>}
        <button className="btn-primary w-full justify-center" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <div className="text-xs muted text-center">
          Default: <code>admin@banksbook.local</code> / <code>Admin@12345</code>
        </div>
      </form>
    </div>
  );
}
