import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  FileSpreadsheet, FileText, Download, FileJson, BarChart3, ShieldCheck,
} from 'lucide-react';
import { Card, CardBody, CardHeader, StatCard, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { EmptyState, Skeleton, ErrorState } from '../../components/ui/States';
import { apiRequest, getAuthToken } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatDateIN } from '../../lib/format';

const ALL_REPORT_TABS = [
  { key: 'sales', label: 'Sales & Invoices', financial: false },
  { key: 'profit', label: 'Gross & Net Profit', financial: true },
  { key: 'product-category', label: 'Product & Category Profit', financial: true },
  { key: 'gst', label: 'GST Filing (GSTR-1 / 3B)', financial: false },
  { key: 'inventory', label: 'Inventory Valuation', financial: false },
  { key: 'purchases', label: 'Purchases', financial: false },
  { key: 'suppliers', label: 'Suppliers & Payables', financial: false },
  { key: 'customers', label: 'Customers & Khata', financial: false },
  { key: 'expenses', label: 'Operating Expenses', financial: false },
  { key: 'discounts', label: 'Discount Impact', financial: false },
  { key: 'payments', label: 'Payment Modes', financial: false },
  { key: 'top-slow-products', label: 'Top & Slow SKUs', financial: false },
];

const DATE_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_year', label: 'This Year' },
  { value: 'all_time', label: 'All Time' },
  { value: 'custom', label: 'Custom Range' },
];

async function triggerReportDownload(reportType, format, preset, from, to) {
  const token = getAuthToken();
  const qs = new URLSearchParams({ format, preset });
  if (preset === 'custom' && from && to) {
    qs.set('from', from);
    qs.set('to', to);
  }
  const res = await fetch(`/api/v1/reports/${reportType}/export?${qs.toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Report export failed.');
  const blob = await res.blob();
  const ext = format === 'json' ? 'json' : format === 'pdf' ? 'pdf' : format === 'csv' ? 'csv' : 'xlsx';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${reportType}-${preset}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

export function ReportsPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canSeeFinancials = hasUserPermission(user, 'financials', 'read');
  const canExport = hasUserPermission(user, 'reports', 'export');

  const availableTabs = useMemo(
    () => ALL_REPORT_TABS.filter((t) => !t.financial || canSeeFinancials),
    [canSeeFinancials]
  );

  const requestedType = searchParams.get('type') || 'sales';
  const activeType = availableTabs.some((t) => t.key === requestedType) ? requestedType : availableTabs[0]?.key || 'sales';

  const [preset, setPreset] = useState(searchParams.get('preset') || 'this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [gstSubTab, setGstSubTab] = useState('hsn');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/reports/${activeType}`, {
        params: {
          preset,
          from: preset === 'custom' ? customFrom : undefined,
          to: preset === 'custom' ? customTo : undefined,
        },
      });
      setReport(res.data);
    } catch (err) {
      setError(err.message || 'Could not generate report.');
    } finally {
      setLoading(false);
    }
  }, [activeType, preset, customFrom, customTo]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExport = async (fmt) => {
    try {
      await triggerReportDownload(activeType, fmt, preset, customFrom, customTo);
      dispatch(pushToast({ type: 'success', title: 'Export Downloaded', message: `${activeType.toUpperCase()} (${fmt.toUpperCase()}) ready.` }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Export Error', message: err.message }));
    }
  };

  const formatCell = (key, val) => {
    if (val === null || val === undefined || val === '') return '—';
    if (key.includes('date') || key.endsWith('_at')) return formatDateIN(val);
    if (['taxable_amount', 'taxable_value', 'total_discount', 'line_discount_total', 'invoice_discount_amount', 'tax_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'grand_total', 'total_value', 'paid_amount', 'balance_due', 'payable_balance', 'outstanding_balance', 'total_spent', 'total_purchased', 'credit_limit', 'amount', 'total_amount', 'revenue', 'ex_tax_sales', 'net_ex_tax_sales', 'historical_cogs', 'gross_profit', 'weighted_avg_cost', 'selling_price', 'cost_value', 'retail_value'].includes(key)) {
      return formatINR(val);
    }
    return String(val);
  };

  const g3b = report?.gstr3b_summary;
  const activeTable = useMemo(() => {
    if (!report) return { title: '', columns: [], rows: [] };
    if (activeType !== 'gst') return { title: report.title, columns: report.columns || [], rows: report.rows || [] };
    if (gstSubTab === 'b2b') {
      return {
        title: 'GSTR-1 Table 4A — B2B Invoices',
        columns: [
          { header: 'Invoice No', key: 'invoice_number' },
          { header: 'Date', key: 'sale_date' },
          { header: 'Buyer GSTIN', key: 'customer_gstin' },
          { header: 'Party', key: 'customer_company_name' },
          { header: 'GST %', key: 'gst_rate', align: 'right' },
          { header: 'Taxable', key: 'taxable_value', align: 'right' },
          { header: 'CGST', key: 'cgst_amount', align: 'right' },
          { header: 'SGST', key: 'sgst_amount', align: 'right' },
          { header: 'IGST', key: 'igst_amount', align: 'right' },
        ],
        rows: report.b2b || [],
      };
    }
    if (gstSubTab === 'b2cs') {
      return {
        title: 'GSTR-1 Table 7 — B2CS Consolidated Summary',
        columns: [
          { header: 'Place of Supply', key: 'place_of_supply' },
          { header: 'GST %', key: 'gst_rate', align: 'right' },
          { header: 'Taxable', key: 'taxable_value', align: 'right' },
          { header: 'CGST', key: 'cgst_amount', align: 'right' },
          { header: 'SGST', key: 'sgst_amount', align: 'right' },
          { header: 'IGST', key: 'igst_amount', align: 'right' },
        ],
        rows: report.b2cs || [],
      };
    }
    if (gstSubTab === 'cdnr') {
      return {
        title: 'GSTR-1 Table 9B — Credit Notes (CDNR / CDNUR)',
        columns: [
          { header: 'Credit Note', key: 'credit_note_number' },
          { header: 'Date', key: 'credit_note_date' },
          { header: 'Against Invoice', key: 'original_invoice_number' },
          { header: 'Table', key: 'table_type' },
          { header: 'Taxable', key: 'taxable_amount', align: 'right' },
          { header: 'Total Refund', key: 'total_amount', align: 'right' },
        ],
        rows: report.credit_notes || [],
      };
    }
    return { title: 'GSTR-1 Table 12 — HSN Summary', columns: report.columns || [], rows: report.hsn_summary || [] };
  }, [report, activeType, gstSubTab]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Business Reports & GST Filing</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Historical-cost profit statements, GSTR-1 / GSTR-3B statutory tables, and server PDF/Excel/CSV exports.
          </p>
        </div>
        {canExport ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={FileSpreadsheet} onClick={() => handleExport('xlsx')}>Excel (.xlsx)</Button>
            <Button size="sm" variant="outline" leftIcon={FileText} onClick={() => handleExport('pdf')}>PDF</Button>
            <Button size="sm" variant="outline" leftIcon={Download} onClick={() => handleExport('csv')}>CSV</Button>
            {activeType === 'gst' ? (
              <Button size="sm" leftIcon={FileJson} onClick={() => handleExport('json')}>GSTR-1 B2B JSON</Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex gap-1.5 overflow-x-auto border-b border-[#E5E2DC] pb-2">
        {availableTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSearchParams({ type: t.key, preset })}
            className={`shrink-0 min-h-10 rounded-lg px-3 text-xs font-semibold cursor-pointer ${activeType === t.key ? 'bg-[#0F6B4E] text-white' : 'bg-white text-[#525866] border border-[#E5E2DC] hover:bg-[#F8F7F4]'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card className="p-3.5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-48">
            <Select id="report-date-preset" label="Date Range Preset" value={preset} onChange={(e) => { setPreset(e.target.value); setSearchParams({ type: activeType, preset: e.target.value }); }} options={DATE_PRESETS} />
          </div>
          {preset === 'custom' ? (
            <>
              <Input id="report-custom-from" type="date" label="From Date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <Input id="report-custom-to" type="date" label="To Date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          ) : null}
          {report?.range ? (
            <div className="pb-2 text-xs text-[#525866]">
              Showing <b className="font-mono-num text-[#14181F]">{report.range.fromDateStr}</b> to <b className="font-mono-num text-[#14181F]">{report.range.toDateStr}</b> (IST)
            </div>
          ) : null}
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={loadReport} /> : loading ? <Skeleton className="h-64 w-full" /> : report ? (
        <div className="space-y-4">
          {report.summary ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard label="Net Sales (Inc. GST)" value={formatINR(report.summary.net_sales ?? 0)} subtext={`${report.summary.invoice_count ?? 0} invoices`} icon={BarChart3} />
              <StatCard label="Net GST Collected" value={formatINR(report.summary.net_tax_collected ?? 0)} accent="blue" />
              {canSeeFinancials && report.summary.gross_profit !== undefined ? (
                <>
                  <StatCard label="Gross Profit (Hist. COGS)" value={formatINR(report.summary.gross_profit)} subtext={`COGS ${formatINR(report.summary.historical_cogs ?? 0)}`} />
                  <StatCard label="Net Profit (After Exp.)" value={formatINR(report.summary.net_profit)} subtext={`Expenses ${formatINR(report.summary.expenses_total ?? 0)}`} accent={Number(report.summary.net_profit) >= 0 ? 'emerald' : 'crimson'} />
                </>
              ) : null}
            </div>
          ) : null}

          {activeType === 'gst' && g3b ? (
            <Card>
              <CardHeader title="GSTR-3B Statutory Tax Netting Summary" subtitle="CGST and SGST are never cross-offset; IGST ITC offsets IGST first, then CGST, then SGST." />
              <CardBody className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg border border-[#E5E2DC] p-3">
                    <div className="font-semibold text-[#14181F] mb-1">Output Tax (Net of Credit Notes)</div>
                    <div>CGST: <b className="font-mono-num">{formatINR(g3b.output_tax_net_of_credit_notes.cgst)}</b> • SGST: <b className="font-mono-num">{formatINR(g3b.output_tax_net_of_credit_notes.sgst)}</b> • IGST: <b className="font-mono-num">{formatINR(g3b.output_tax_net_of_credit_notes.igst)}</b></div>
                  </div>
                  <div className="rounded-lg border border-[#E5E2DC] p-3">
                    <div className="font-semibold text-[#0F6B4E] mb-1">Eligible Purchase ITC</div>
                    <div>CGST: <b className="font-mono-num">{formatINR(g3b.eligible_itc.cgst)}</b> • SGST: <b className="font-mono-num">{formatINR(g3b.eligible_itc.sgst)}</b> • IGST: <b className="font-mono-num">{formatINR(g3b.eligible_itc.igst)}</b></div>
                  </div>
                  <div className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3">
                    <div className="font-semibold text-[#B91C1C] mb-1">Net Cash Tax Payable</div>
                    <div>CGST: <b className="font-mono-num">{formatINR(g3b.tax_payable.cgst)}</b> • SGST: <b className="font-mono-num">{formatINR(g3b.tax_payable.sgst)}</b> • IGST: <b className="font-mono-num">{formatINR(g3b.tax_payable.igst)}</b></div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[['hsn', `HSN Summary (${report.hsn_summary?.length || 0})`], ['b2b', `GSTR-1 B2B (${report.b2b?.length || 0})`], ['b2cs', `GSTR-1 B2CS (${report.b2cs?.length || 0})`], ['cdnr', `CDNR / Credit Notes (${report.credit_notes?.length || 0})`]].map(([k, lbl]) => (
                    <button key={k} type="button" onClick={() => setGstSubTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${gstSubTab === k ? 'bg-[#0F6B4E] text-white' : 'bg-[#F2EFE9] text-[#525866]'}`}>{lbl}</button>
                  ))}
                </div>
              </CardBody>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <CardHeader title={activeTable.title} subtitle={`${activeTable.rows.length} row(s)`} />
            {activeTable.rows.length === 0 ? (
              <CardBody><EmptyState title="No records in selected range" description="Adjust the date range preset above to inspect historical entries." /></CardBody>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
                    <tr>{activeTable.columns.map((col) => <th key={col.key} className={`px-4 py-3 ${col.align === 'right' ? 'text-right' : ''}`}>{col.header}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DC]">
                    {activeTable.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F8F7F4]">
                        {activeTable.columns.map((col) => (
                          <td key={col.key} className={`px-4 py-2.5 ${col.align === 'right' ? 'text-right font-mono-num' : ''}`}>{formatCell(col.key, row[col.key])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}


