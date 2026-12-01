import React, { useRef, useState } from 'react';
import { Download, Upload, FileSpreadsheet, AlertCircle } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiClient } from '../../lib/api';

export function ProductCsvModal({ open, onClose, canWrite = false, onImported }) {
  const fileRef = useRef(null);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState([]);

  const triggerDownload = async (url, filename, key) => {
    setDownloading(key);
    setError('');
    try {
      const res = await apiClient.get(url, { responseType: 'blob' });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError(err.message || 'Download failed.');
    } finally {
      setDownloading('');
    }
  };

  const handleFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setError('');
    setRowErrors([]);
  };

  const handleImport = async () => {
    if (!csvText.trim()) {
      setError('Upload a CSV file or paste CSV rows first.');
      return;
    }
    setImporting(true);
    setError('');
    setRowErrors([]);
    try {
      const res = await apiClient.post('/products/import', { csv_text: csvText });
      onImported?.(res.data?.data);
      setCsvText('');
      onClose?.();
    } catch (err) {
      setError(err.message || 'CSV import failed.');
      if (Array.isArray(err.details)) setRowErrors(err.details);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Bulk CSV / Excel Import & Export" description="Export your live product & variant catalog or import multiple items via CSV." size="lg" preventClose={importing}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3.5">
          <Button size="sm" variant="outline" leftIcon={Download} loading={downloading === 'csv'} onClick={() => triggerDownload('/products/export?format=csv', 'products-catalog.csv', 'csv')}>
            Export CSV
          </Button>
          <Button size="sm" variant="outline" leftIcon={FileSpreadsheet} loading={downloading === 'xlsx'} onClick={() => triggerDownload('/products/export?format=xlsx', 'products-catalog.xlsx', 'xlsx')}>
            Export Excel (.xlsx)
          </Button>
          <Button size="sm" variant="secondary" leftIcon={Download} loading={downloading === 'tpl'} onClick={() => triggerDownload('/products/import-template', 'products-import-template.csv', 'tpl')}>
            Download Sample CSV Template
          </Button>
        </div>

        {error ? (
          <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 p-3 text-xs text-[#B91C1C] space-y-1">
            <div className="flex items-center gap-1.5 font-semibold"><AlertCircle className="h-4 w-4 shrink-0" /><span>{error}</span></div>
            {rowErrors.length > 0 ? (
              <ul className="list-disc pl-5 space-y-0.5">
                {rowErrors.slice(0, 6).map((re, i) => <li key={i}>Row {re.row}: {re.message}</li>)}
              </ul>
            ) : null}
          </div>
        ) : null}

        {canWrite ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#14181F]">Import CSV File or Paste Rows</span>
              <div>
                <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFileSelect} className="hidden" data-testid="csv-file-input" />
                <Button size="sm" variant="outline" leftIcon={Upload} onClick={() => fileRef.current?.click()}>
                  Choose CSV File
                </Button>
              </div>
            </div>
            <Textarea
              id="csv-paste-box"
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="product_name,product_type,category_name,brand,unit_code,gst_rate,variant_name,attributes_json,sku,purchase_price,mrp,selling_price,stock_qty"
              className="font-mono-num text-xs"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose} disabled={importing}>Cancel</Button>
              <Button loading={importing} onClick={handleImport}>Validate & Import CSV</Button>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
