import React, { useState } from 'react';
import { Upload, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { apiRequest, getAuthToken } from '../../lib/api';

export async function downloadCustomerCsvFile(apiPath, filename) {
  const token = getAuthToken();
  const res = await fetch(`/api/v1${apiPath}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Unable to download CSV file.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function CustomerCsvModal({ open, onClose, onImported }) {
  const [csvText, setCsvText] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setPreview(null);
    setErr('');
  };

  const runPreview = async () => {
    if (!csvText.trim()) {
      setErr('Upload a CSV file or paste CSV content first.');
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const res = await apiRequest('/customers/import/preview', {
        method: 'POST',
        body: { csv_text: csvText },
      });
      setPreview(res.data);
    } catch (error) {
      setErr(error.message || 'CSV preview failed.');
    } finally {
      setLoading(false);
    }
  };

  const runImport = async (importValidOnly = false) => {
    setLoading(true);
    setErr('');
    try {
      const res = await apiRequest('/customers/import', {
        method: 'POST',
        body: { csv_text: csvText, import_valid_only: importValidOnly },
      });
      setCsvText('');
      setPreview(null);
      onImported?.(res.data);
      onClose?.();
    } catch (error) {
      setErr(error.message || 'Customer import failed.');
    } finally {
      setLoading(false);
    }
  };

  const hasRejected = preview && (preview.invalidCount > 0 || preview.duplicateCount > 0);

  return (
    <Modal open={open} onClose={onClose} title="Import Customers from CSV" description="Preview, validate, and detect duplicates before importing customer records." size="lg">
      <div className="space-y-4">
        {err ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">{err}</div> : null}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] p-3 text-xs">
          <span className="text-[#525866]">Required columns: <b>name, phone</b>. Optional: email, date_of_birth, address, city, state, pincode, company_name, gstin, notes.</span>
          <Button size="sm" variant="outline" leftIcon={Download} onClick={() => downloadCustomerCsvFile('/customers/import-template', 'customers-import-template.csv')}>
            Sample CSV
          </Button>
        </div>

        <div className="space-y-2">
          <label htmlFor="customer-csv-file" className="block text-xs font-semibold text-[#14181F]">Upload CSV File or Paste Rows</label>
          <input id="customer-csv-file" type="file" accept=".csv,text/csv" onChange={handleFileChange} className="block w-full text-xs text-[#525866] file:mr-3 file:rounded-lg file:border file:border-[#E5E2DC] file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium hover:file:bg-[#F8F7F4]" />
          <Textarea id="customer-csv-text" rows={4} value={csvText} onChange={(e) => { setCsvText(e.target.value); setPreview(null); }} placeholder="name,phone,email,city,state&#10;Riya Kulkarni,9820445566,,Pune,Maharashtra" />
        </div>

        {preview ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="success">Valid: {preview.validCount}</Badge>
              <Badge variant={preview.duplicateCount > 0 ? 'warning' : 'neutral'}>Duplicates: {preview.duplicateCount}</Badge>
              <Badge variant={preview.invalidCount > 0 ? 'danger' : 'neutral'}>Invalid: {preview.invalidCount}</Badge>
            </div>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-[#E5E2DC]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
                  <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Name / Phone</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Validation Details</th></tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC]">
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono-num">{r.rowNumber}</td>
                      <td className="px-3 py-2"><div className="font-medium text-[#14181F]">{r.normalized.name || '—'}</div><div className="font-mono-num text-[11px] text-[#6E7687]">{r.normalized.phone || '—'}</div></td>
                      <td className="px-3 py-2"><Badge variant={r.status === 'valid' ? 'success' : r.status === 'duplicate' ? 'warning' : 'danger'}>{r.status}</Badge></td>
                      <td className="px-3 py-2 text-[#525866]">{r.errors.length ? r.errors.join(' ') : 'Ready to import'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E5E2DC] pt-3">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="outline" loading={loading} leftIcon={Upload} onClick={runPreview}>Preview & Validate</Button>
          {preview && !hasRejected && preview.validCount > 0 ? (
            <Button loading={loading} leftIcon={CheckCircle2} onClick={() => runImport(false)}>
              Import {preview.validCount} Customer(s)
            </Button>
          ) : null}
          {preview && hasRejected && preview.validCount > 0 ? (
            <Button variant="secondary" loading={loading} leftIcon={AlertTriangle} onClick={() => runImport(true)}>
              Import {preview.validCount} Valid Row(s) Only
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

