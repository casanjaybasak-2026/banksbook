'use client';
import { useState, useRef } from 'react';
import { AppShell } from '@/components/AppShell';
import { api } from '@/lib/api';
import { UploadCloud, FileText, CheckCircle2, XCircle } from 'lucide-react';

const KINDS = [
  { v: 'bank_statement', l: 'Bank Statement' },
  { v: 'invoice',        l: 'Invoice' },
  { v: 'gst_2a',         l: 'GSTR-2A' },
  { v: 'gst_2b',         l: 'GSTR-2B' },
  { v: '26as',           l: 'Form 26AS' },
  { v: 'tds',            l: 'TDS Statement' },
  { v: 'financials',     l: 'Financial Statements' },
  { v: 'other',          l: 'Other' },
];

interface Row { name: string; status: string; id?: string; error?: string; }

export default function UploadPage() {
  const [kind, setKind] = useState('bank_statement');
  const [items, setItems] = useState<Row[]>([]);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function send(files: FileList | File[]) {
    const arr = Array.from(files);
    for (const f of arr) {
      const row: Row = { name: f.name, status: 'uploading' };
      setItems((s) => [row, ...s]);
      const fd = new FormData();
      fd.append('file', f);
      fd.append('kind', kind);
      try {
        const { data } = await api.post('/api/uploads', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        if (data.duplicate) updateRow(f.name, { status: 'duplicate' });
        else updateRow(f.name, { status: 'queued', id: data.id });
        // Lightweight polling
        if (data.id) pollStatus(data.id, f.name);
      } catch (e: any) {
        updateRow(f.name, { status: 'failed', error: e?.response?.data?.error || e.message });
      }
    }
  }

  function updateRow(name: string, patch: Partial<Row>) {
    setItems((s) => s.map((r) => (r.name === name ? { ...r, ...patch } : r)));
  }

  async function pollStatus(id: string, name: string, attempts = 0) {
    if (attempts > 30) return;
    try {
      const { data } = await api.get(`/api/uploads/${id}`);
      if (data.status === 'parsed' || data.status === 'failed') {
        updateRow(name, { status: data.status, error: data.error });
        return;
      }
    } catch { /* ignore */ }
    setTimeout(() => pollStatus(id, name, attempts + 1), 2000);
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Upload</h1>
          <p className="text-sm muted">Drag & drop multiple files. AI will OCR, extract and classify them.</p>
        </div>

        <div className="card p-4 flex items-center gap-3">
          <label className="text-sm muted">Document kind</label>
          <select className="input max-w-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}
          </select>
        </div>

        <div
          className={`card p-10 text-center cursor-pointer transition ${drag ? 'ring-2 ring-brand-500' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files) send(e.dataTransfer.files); }}
          onClick={() => inputRef.current?.click()}
        >
          <UploadCloud size={36} className="mx-auto mb-3 muted" />
          <div className="font-medium">Drop files here or click to browse</div>
          <div className="text-xs muted mt-1">PDF, XLSX, CSV, DOCX, PNG, JPG · max 50MB</div>
          <input ref={inputRef} type="file" hidden multiple
            onChange={(e) => e.target.files && send(e.target.files)} />
        </div>

        {items.length > 0 && (
          <div className="card overflow-hidden">
            <table className="table">
              <thead>
                <tr><th>File</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {items.map((r, i) => (
                  <tr key={i}>
                    <td className="flex items-center gap-2"><FileText size={16} /> {r.name}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="text-xs text-red-600">{r.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'parsed')   return <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 size={14}/> Parsed</span>;
  if (status === 'failed')   return <span className="inline-flex items-center gap-1 text-red-600"><XCircle size={14}/> Failed</span>;
  if (status === 'duplicate')return <span className="inline-flex items-center gap-1 text-amber-600">Duplicate</span>;
  if (status === 'queued')   return <span className="inline-flex items-center gap-1 muted">Parsing…</span>;
  return <span className="inline-flex items-center gap-1 muted">{status}</span>;
}
