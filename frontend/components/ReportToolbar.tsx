'use client';
import { Download, FileSpreadsheet, FileText, Code2 } from 'lucide-react';
import { session } from '@/lib/api';

export function ReportToolbar({ basename }: { basename: 'trial-balance' }) {
  const base = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:4000';
  const fy = session.fyId;
  const tok = session.token;
  const cid = session.companyId;

  if (!fy || !tok || !cid) return null;

  function open(path: string) {
    // Use fetch + blob so we can attach Authorization header reliably.
    fetch(`${base}${path}?fy_id=${fy}`, {
      headers: { Authorization: `Bearer ${tok}`, 'X-Company-Id': cid },
    }).then((r) => r.blob()).then((b) => {
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url; a.download = path.split('/').pop() || 'download';
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    });
  }

  return (
    <div className="flex gap-2 flex-wrap">
      <button className="btn-secondary" onClick={() => open(`/api/exports/${basename}.xlsx`)}>
        <FileSpreadsheet size={14}/> Excel
      </button>
      <button className="btn-secondary" onClick={() => open(`/api/exports/${basename}.pdf`)}>
        <FileText size={14}/> PDF
      </button>
      <button className="btn-secondary" onClick={() => open(`/api/exports/vouchers.tally.xml`)}>
        <Code2 size={14}/> Tally XML
      </button>
      <button className="btn-secondary" onClick={() => open(`/api/exports/all.json`)}>
        <Download size={14}/> JSON
      </button>
    </div>
  );
}
