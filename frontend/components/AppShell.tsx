'use client';
import { ReactNode, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard, Upload, BookOpen, Receipt, FileBarChart2,
  GitCompare, LogOut, Sun, Moon, ChevronDown,
} from 'lucide-react';
import { api, session } from '@/lib/api';
import clsx from 'clsx';

interface Company { id: string; name: string; }
interface Fy { id: string; label: string; }

const NAV = [
  { href: '/',                     label: 'Dashboard',       icon: LayoutDashboard },
  { href: '/upload',               label: 'Upload',          icon: Upload },
  { href: '/transactions',         label: 'Bank Txns',       icon: Receipt },
  { href: '/ledgers',              label: 'Ledgers',         icon: BookOpen },
  { href: '/reports/trial-balance',label: 'Trial Balance',   icon: FileBarChart2 },
  { href: '/reports/profit-loss',  label: 'P & L',           icon: FileBarChart2 },
  { href: '/reports/balance-sheet',label: 'Balance Sheet',   icon: FileBarChart2 },
  { href: '/reconciliation',       label: 'Reconcile',       icon: GitCompare },
];

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [fys, setFys] = useState<Fy[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [fyId, setFyId] = useState<string | null>(null);

  useEffect(() => {
    const t = (localStorage.getItem('bb_theme') as 'light' | 'dark') || 'light';
    setTheme(t);
    if (!session.token) { router.push('/login'); return; }

    api.get('/api/companies').then((r) => {
      const cs: Company[] = r.data.companies || [];
      setCompanies(cs);
      const cid = session.companyId || cs[0]?.id || null;
      if (cid) {
        session.setCompany(cid);
        setCompanyId(cid);
      }
    }).catch(() => {});
  }, [router]);

  useEffect(() => {
    if (!companyId) return;
    api.get(`/api/companies/${companyId}/financial-years`).then((r) => {
      const list: Fy[] = r.data.financial_years || [];
      setFys(list);
      const fid = session.fyId || list[0]?.id || null;
      if (fid) { session.setFy(fid); setFyId(fid); }
    }).catch(() => {});
  }, [companyId]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('bb_theme', next);
    document.documentElement.classList.toggle('dark', next === 'dark');
  }

  function logout() { session.clear(); router.push('/login'); }

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside className="w-60 shrink-0 card border-r-0 rounded-none border-l-0 border-t-0 hidden md:flex flex-col">
        <div className="px-5 py-4 border-b" style={{ borderColor: 'rgb(var(--border))' }}>
          <div className="font-bold text-lg tracking-tight">BanksBook</div>
          <div className="text-xs muted">AI Accounting</div>
        </div>
        <nav className="px-2 py-3 flex-1 space-y-0.5">
          {NAV.map((n) => {
            const active = pathname === n.href || (n.href !== '/' && pathname.startsWith(n.href));
            const Icon = n.icon;
            return (
              <Link key={n.href} href={n.href}
                className={clsx(
                  'flex items-center gap-2 px-3 py-2 rounded-md text-sm',
                  active ? 'bg-brand-600 text-white' : 'hover:bg-black/5 dark:hover:bg-white/5'
                )}>
                <Icon size={16} />
                <span>{n.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="px-3 py-3 border-t text-xs muted" style={{ borderColor: 'rgb(var(--border))' }}>
          v0.1.0 · ICAI / Schedule III
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 flex items-center justify-between border-b card rounded-none border-l-0 border-r-0 border-t-0">
          <div className="flex items-center gap-3">
            <CompanyPicker companies={companies} value={companyId}
              onChange={(v) => { session.setCompany(v); setCompanyId(v); }} />
            <FyPicker fys={fys} value={fyId}
              onChange={(v) => { session.setFy(v); setFyId(v); }} />
          </div>
          <div className="flex items-center gap-2">
            <button className="btn-secondary" onClick={toggleTheme} title="Toggle theme">
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button className="btn-secondary" onClick={logout} title="Sign out">
              <LogOut size={16} /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

function CompanyPicker({ companies, value, onChange }:
  { companies: Company[]; value: string | null; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <select className="input pr-8" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {companies.length === 0 && <option value="">(no company)</option>}
        {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
}
function FyPicker({ fys, value, onChange }:
  { fys: Fy[]; value: string | null; onChange: (v: string) => void }) {
  return (
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value)}>
      {fys.length === 0 && <option value="">(no FY)</option>}
      {fys.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
    </select>
  );
}
