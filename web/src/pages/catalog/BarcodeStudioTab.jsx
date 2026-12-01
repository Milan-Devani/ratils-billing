import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ScanBarcode, Wand2, Printer, Download, Plus, Trash2, Camera } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { BarcodeScannerModal, useUsbBarcodeScanner } from '../../components/catalog/BarcodeScannerModal';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatNumber } from '../../lib/format';

export function BarcodeStudioTab({ initialQueue = [] }) {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const canGenerate = hasUserPermission(user, 'barcodes', 'generate') || hasUserPermission(user, 'products', 'write');

  const [scanCode, setScanCode] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [scanPreviewSvg, setScanPreviewSvg] = useState('');
  const [scanError, setScanError] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [variants, setVariants] = useState([]);
  const [missingOnly, setMissingOnly] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState(false);
  const [printing, setPrinting] = useState(false);

  const [queue, setQueue] = useState(initialQueue);
  const [paperSize, setPaperSize] = useState('A4_3X8');

  useEffect(() => {
    if (initialQueue.length > 0) setQueue(initialQueue);
  }, [initialQueue]);

  const loadVariants = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 40, search: search || undefined };
      if (missingOnly === 'missing') params.missing_barcode = 'true';
      const res = await apiClient.get('/variants', { params });
      setVariants(res.data?.data || []);
    } catch {
      // handled inline
    } finally {
      setLoading(false);
    }
  }, [search, missingOnly]);

  useEffect(() => {
    loadVariants();
  }, [loadVariants]);

  const performLookup = useCallback(async (raw) => {
    const code = String(raw || '').trim();
    if (!code) return;
    setScanCode(code);
    setScanError('');
    try {
      const [lookRes, prevRes] = await Promise.all([
        apiClient.get('/barcodes/lookup', { params: { code } }),
        apiClient.get('/barcodes/preview', { params: { code, format: 'svg' } }).catch(() => ({ data: { data: { svg: '' } } })),
      ]);
      setScanResult(lookRes.data.data);
      setScanPreviewSvg(prevRes.data?.data?.svg || '');
    } catch (err) {
      setScanResult(null);
      setScanPreviewSvg('');
      setScanError(err.message || `No active product found for "${code}".`);
    }
  }, []);

  useUsbBarcodeScanner(performLookup, true);

  return renderBarcodeStudio({
    scanCode, setScanCode, scanResult, scanPreviewSvg, scanError, scannerOpen, setScannerOpen,
    performLookup, variants, missingOnly, setMissingOnly, search, setSearch, loading, loadVariants,
    canGenerate, assigning, setAssigning, printing, setPrinting, queue, setQueue, paperSize, setPaperSize, dispatch,
  });
}

function renderBarcodeStudio(ctx) {
  const {
    scanCode, setScanCode, scanResult, scanPreviewSvg, scanError, scannerOpen, setScannerOpen,
    performLookup, variants, missingOnly, setMissingOnly, search, setSearch, loading, loadVariants,
    canGenerate, assigning, setAssigning, printing, setPrinting, queue, setQueue, paperSize, setPaperSize, dispatch,
  } = ctx;

  const handleBulkAssign = async () => {
    setAssigning(true);
    try {
      const res = await apiClient.post('/barcodes/assign-bulk', { only_missing: true });
      const count = res.data?.data?.assignedCount || 0;
      dispatch(pushToast({ type: 'success', title: 'Barcodes Assigned', message: `Generated ${count} unique Code 128 barcode(s).` }));
      loadVariants();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Generation Failed', message: err.message }));
    } finally {
      setAssigning(false);
    }
  };

  const addToQueue = (v) => {
    setQueue((prev) => {
      const exists = prev.find((i) => i.variant_id === v.id);
      if (exists) {
        return prev.map((i) => (i.variant_id === v.id ? { ...i, copies: i.copies + 1 } : i));
      }
      return [
        ...prev,
        {
          variant_id: v.id,
          product_name: v.product_name,
          variant_name: v.variant_name,
          sku: v.sku,
          barcode: v.barcode || v.sku,
          selling_price: v.selling_price,
          mrp: v.mrp,
          copies: 2,
        },
      ];
    });
  };

  const downloadOrPrintPdf = async (openForPrint = false) => {
    if (!queue.length) return;
    setPrinting(true);
    try {
      const layoutMap = {
        A4_3X8: { paperSize: 'A4', columns: 3, rows: 8 },
        ROLL_50X25: { paperSize: 'ROLL_50X25', columns: 1, rows: 1 },
        ROLL_38X25: { paperSize: 'ROLL_38X25', columns: 1, rows: 1 },
      };
      const res = await apiClient.post(
        '/barcodes/labels/pdf',
        { items: queue, config: layoutMap[paperSize] || layoutMap.A4_3X8 },
        { responseType: 'blob' }
      );
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      if (openForPrint) {
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `barcode-labels-${Date.now()}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Label PDF Error', message: err.message }));
    } finally {
      setPrinting(false);
    }
  };

  return renderBarcodeStudioMarkup({
    scanCode, setScanCode, scanResult, scanPreviewSvg, scanError, scannerOpen, setScannerOpen,
    performLookup, variants, missingOnly, setMissingOnly, search, setSearch, loading,
    canGenerate, assigning, handleBulkAssign, printing, downloadOrPrintPdf,
    queue, setQueue, addToQueue, paperSize, setPaperSize,
  });
}


function renderBarcodeStudioMarkup(p) {
  const {
    scanCode, setScanCode, scanResult, scanPreviewSvg, scanError, scannerOpen, setScannerOpen,
    performLookup, variants, missingOnly, setMissingOnly, search, setSearch, loading,
    canGenerate, assigning, handleBulkAssign, printing, downloadOrPrintPdf,
    queue, setQueue, addToQueue, paperSize, setPaperSize,
  } = p;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Live Barcode Scanner & POS Lookup Verification"
          subtitle="Scan with any USB/Bluetooth keyboard scanner, mobile camera, or enter a barcode / SKU"
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" leftIcon={Camera} onClick={() => setScannerOpen(true)}>
                Camera / USB Scan
              </Button>
              {canGenerate ? (
                <Button size="sm" variant="secondary" leftIcon={Wand2} loading={assigning} onClick={handleBulkAssign}>
                  Bulk Generate Missing Barcodes
                </Button>
              ) : null}
            </div>
          }
        />
        <CardBody className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              performLookup(scanCode);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="flex-1">
              <Input
                id="bc-lookup-input"
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Scan or type Code 128 / EAN barcode or SKU and press Enter..."
                leftIcon={ScanBarcode}
              />
            </div>
            <Button type="submit" leftIcon={ScanBarcode}>Lookup Item</Button>
          </form>

          {scanError ? (
            <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
              {scanError}
            </div>
          ) : null}

          {scanResult ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#B7E2D0] bg-[#E6F4EE]/55 p-4">
              <div className="space-y-1 text-xs">
                <div className="font-display text-base font-bold text-[#14181F]">
                  {scanResult.product_name} <span className="font-normal text-[#525866]">({scanResult.variant_name})</span>
                </div>
                <div className="font-mono-num text-[#525866]">
                  SKU: <strong className="text-[#14181F]">{scanResult.sku}</strong> • Barcode: <strong className="text-[#14181F]">{scanResult.barcode || '—'}</strong> • GST: {Number(scanResult.gst_rate)}%
                </div>
                <div className="font-mono-num">
                  Selling Price: <strong className="text-sm text-[#0F6B4E]">{formatINR(scanResult.selling_price)}</strong> • Stock: <strong>{formatNumber(scanResult.stock_qty)} {scanResult.unit_code}</strong>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {scanPreviewSvg ? (
                  <div className="rounded bg-white p-2 border border-[#E5E2DC] max-w-[180px]" dangerouslySetInnerHTML={{ __html: scanPreviewSvg }} />
                ) : null}
                <Button size="sm" leftIcon={Plus} onClick={() => addToQueue(scanResult)}>Queue Label</Button>
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {renderBarcodeQueueAndList({
        variants, missingOnly, setMissingOnly, search, setSearch, loading,
        printing, downloadOrPrintPdf, queue, setQueue, addToQueue, paperSize, setPaperSize,
        scannerOpen, setScannerOpen, performLookup,
      })}
    </div>
  );
}


function renderBarcodeQueueAndList(p) {
  const {
    variants, missingOnly, setMissingOnly, search, setSearch, loading,
    printing, downloadOrPrintPdf, queue, setQueue, addToQueue, paperSize, setPaperSize,
    scannerOpen, setScannerOpen, performLookup,
  } = p;

  const totalStickers = queue.reduce((s, i) => s + Number(i.copies || 1), 0);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <Card>
          <CardHeader title="Product & Variant Barcodes" subtitle="Add items to your label print sheet or filter missing barcodes" />
          <CardBody>
            <DataTable
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder="Filter product, SKU, or barcode..."
              filterSlot={
                <div className="w-full sm:w-48">
                  <Select
                    aria-label="Barcode filter"
                    value={missingOnly}
                    onChange={(e) => setMissingOnly(e.target.value)}
                    options={[
                      { value: 'all', label: 'All Variants' },
                      { value: 'missing', label: 'Missing Barcodes Only' },
                    ]}
                  />
                </div>
              }
              columns={[
                { key: 'product_name', header: 'Item', render: (r) => <div><div className="font-semibold">{r.product_name}</div><div className="text-xs text-[#525866]">{r.variant_name} • {r.sku}</div></div> },
                { key: 'barcode', header: 'Code 128 / Barcode', numeric: true, render: (r) => (r.barcode ? <Badge variant="brand">{r.barcode}</Badge> : <Badge variant="warning">Missing</Badge>) },
                { key: 'selling_price', header: 'Price', align: 'right', numeric: true, render: (r) => formatINR(r.selling_price) },
                { key: 'act', header: '', align: 'right', render: (r) => <Button size="sm" variant="outline" leftIcon={Plus} onClick={() => addToQueue(r)}>Queue</Button> },
              ]}
              rows={variants}
              loading={loading}
            />
          </CardBody>
        </Card>
      </div>

      <div className="lg:col-span-5">
        <Card>
          <CardHeader
            title={`Label Print Queue (${totalStickers} stickers)`}
            subtitle="Download printable Code 128 PDF or print sticker rolls"
          />
          <CardBody className="space-y-3.5">
            <Select
              id="lbl-paper"
              label="Sticker Sheet / Roll Layout"
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value)}
              options={[
                { value: 'A4_3X8', label: 'A4 Sticker Sheet (3 × 8 = 24 labels/page)' },
                { value: 'ROLL_50X25', label: 'Thermal Barcode Roll (50mm × 25mm)' },
                { value: 'ROLL_38X25', label: 'Thermal Barcode Roll (38mm × 25mm)' },
              ]}
            />

            {queue.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#CFCAC0] p-6 text-center text-xs text-[#525866]">
                Click <strong>Queue</strong> next to any item or scan a barcode to build your label sheet.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC] max-h-64 overflow-y-auto">
                {queue.map((item) => (
                  <div key={item.variant_id} className="flex items-center justify-between gap-2 p-2.5 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#14181F]">{item.product_name} ({item.variant_name})</div>
                      <div className="font-mono-num text-[#525866]">{item.barcode} • {formatINR(item.selling_price)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min="1"
                        max="200"
                        aria-label={`Copies for ${item.product_name}`}
                        value={item.copies}
                        onChange={(e) =>
                          setQueue((prev) =>
                            prev.map((q) => (q.variant_id === item.variant_id ? { ...q, copies: Math.max(1, Number(e.target.value || 1)) } : q))
                          )
                        }
                        className="w-16 rounded border border-[#E5E2DC] px-2 py-1 text-center font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((q) => q.variant_id !== item.variant_id))}
                        aria-label="Remove from queue"
                        className="rounded p-1.5 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" leftIcon={Download} disabled={!queue.length} loading={printing} className="flex-1" onClick={() => downloadOrPrintPdf(false)}>
                Download PDF
              </Button>
              <Button size="sm" variant="secondary" leftIcon={Printer} disabled={!queue.length} loading={printing} className="flex-1" onClick={() => downloadOrPrintPdf(true)}>
                Print Labels
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>

      <BarcodeScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={performLookup} />
    </div>
  );
}

