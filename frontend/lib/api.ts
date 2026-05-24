'use client';
import axios, { type AxiosInstance } from 'axios';

const baseURL = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:4000';

export const api: AxiosInstance = axios.create({ baseURL, withCredentials: false });

api.interceptors.request.use((cfg) => {
  if (typeof window !== 'undefined') {
    const tok = localStorage.getItem('bb_token');
    const cid = localStorage.getItem('bb_company_id');
    if (tok) cfg.headers.Authorization = `Bearer ${tok}`;
    if (cid) cfg.headers['X-Company-Id'] = cid;
  }
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (typeof window !== 'undefined' && err?.response?.status === 401) {
      localStorage.removeItem('bb_token');
      if (!location.pathname.startsWith('/login')) location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export const session = {
  get token() { return typeof window !== 'undefined' ? localStorage.getItem('bb_token') : null; },
  get companyId() { return typeof window !== 'undefined' ? localStorage.getItem('bb_company_id') : null; },
  setToken(t: string) { localStorage.setItem('bb_token', t); },
  setCompany(id: string) { localStorage.setItem('bb_company_id', id); },
  setFy(id: string) { localStorage.setItem('bb_fy_id', id); },
  get fyId() { return typeof window !== 'undefined' ? localStorage.getItem('bb_fy_id') : null; },
  clear() {
    localStorage.removeItem('bb_token');
    localStorage.removeItem('bb_company_id');
    localStorage.removeItem('bb_fy_id');
  },
};

export function inr(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '-';
  const v = typeof n === 'string' ? Number(n) : n;
  if (isNaN(v)) return '-';
  return v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
