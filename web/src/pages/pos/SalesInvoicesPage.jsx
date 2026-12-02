import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Plus, Search, Printer, Eye, RotateCcw, Wallet } from 'lucide-react';
import { Card, StatCard, Badge } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { EmptyState, Skeleton } from '../../components/ui/States';
import { apiRequest } from '../../lib/api';
import { formatINR, formatDateTime } from '../../lib/format';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { openAuthenticatedPrintWindow } from './PosSharedModals';
import {
  InvoiceDetailDrawer,
  RecordInvoicePaymentModal,
  SaleReturnModal,
  CancelInvoiceModal,
} from './SalesReturnAndActionModals';

export function SalesInvoicesPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canSell = hasUserPermission(user, 'pos', 'sell');
  const canWriteSales = hasUserPermission(user, 'sales', 'write');

  const activeTab = searchParams.get('tab') === 'returns' ? 'returns' : 'invoices';
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [summary, setSummary] = useState(null);
  const [sales, setSales] = useState([]);
  const [creditNotes, setCreditNotes] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedSale, setSelectedSale] = useState(null);
  const [paySale, setPaySale] = useState(null);
  const [returnSale, setReturnSale] = useState(null);
  const [cancelSale, setCancelSale] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (paymentStatus) qs.set('payment_status', paymentStatus);
      if (statusFilter) qs.set('status', statusFilter);
      if (paymentMethod) qs.set('payment_method', paymentMethod);
      if (fromDate) qs.set('from', `${fromDate}T00:00:00`);
      if (toDate) qs.set('to', `${toDate}T23:59:59`);

      const [sumRes, listRes] = await Promise.all([
        apiRequest(`/sales/summary?${qs.toString()}`),
        activeTab === 'returns'
          ? apiRequest(`/credit-notes?search=${encodeURIComponent(search.trim())}`)
          : apiRequest(`/sales?${qs.toString()}`),
      ]);
      setSummary(sumRes.data);
      if (activeTab === 'returns') setCreditNotes(listRes.data || []);
      else setSales(listRes.data || []);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Load failed', message: err.message }));
    } finally {
      setLoading(false);
    }
  }, [search, paymentStatus, statusFilter, paymentMethod, fromDate, toDate, activeTab, dispatch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openInvoiceDetails = async (saleId) => {
    try {
      const res = await apiRequest(`/sales/${saleId}`);
      setSelectedSale(res.data);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-[#14181F]">Sales & GST Invoices</h1>
          <p className="text-xs text-[#525866]">Audit counter invoices, reprint A4/thermal receipts, settle balances, and issue credit notes.</p>
        </div>
        {canSell ? <Button leftIcon={Plus} onClick={() => navigate('/app/pos')}>New POS Sale</Button> : null}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label="Active Invoices" value={summary?.total_invoices ?? 0} subtext={`${summary?.cancelled_count ?? 0} voided`} />
        <StatCard label="Gross Sales" value={formatINR(summary?.gross_sales ?? 0)} />
        <StatCard label="Total Collected" value={formatINR(summary?.total_collected ?? 0)} />
        <StatCard label="Receivable Due" value={formatINR(summary?.balance_due_total ?? 0)} accent="crimson" />
        <StatCard label="Returns / CNs" value={formatINR(summary?.returned_total ?? 0)} subtext={`${summary?.credit_notes_count ?? 0} credit notes`} accent="amber" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] pb-2">
        <div className="flex gap-2">
          <button type="button" onClick={() => setSearchParams({})} className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold cursor-pointer ${activeTab === 'invoices' ? 'bg-[#0F6B4E] text-white' : 'bg-white text-[#525866] border border-[#E5E2DC]'}`}>
            Sales Invoices
          </button>
          <button type="button" onClick={() => setSearchParams({ tab: 'returns' })} className={`min-h-10 rounded-lg px-3.5 text-xs font-semibold cursor-pointer ${activeTab === 'returns' ? 'bg-[#0F6B4E] text-white' : 'bg-white text-[#525866] border border-[#E5E2DC]'}`}>
            Credit Notes & Returns
          </button>
        </div>
      </div>

      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2">
            <Input id="sales-search" leftIcon={Search} placeholder="Search invoice no, customer, phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {activeTab === 'invoices' ? (
            <>
              <Select id="filter-pay-status" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                <option value="">All Payment Status</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid / Credit</option>
                <option value="refunded">Refunded</option>
              </Select>
              <Select id="filter-sale-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Bill Status</option>
                <option value="completed">Completed</option>
                <option value="partial_return">Partial Return</option>
                <option value="returned">Returned</option>
                <option value="cancelled">Cancelled</option>
              </Select>
              <Select id="filter-pay-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="">All Tenders</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="split">Split</option>
                <option value="credit">Credit</option>
              </Select>
              <div className="flex gap-1.5">
                <Input id="filter-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="From date" />
                <Input id="filter-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="To date" />
              </div>
            </>
          ) : null}
        </div>
      </Card>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : activeTab === 'returns' ? (
        creditNotes.length === 0 ? (
          <EmptyState title="No credit notes found" description="Issued sales returns and GST credit notes will appear here." />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DC] bg-[#F8F7F4] text-[#525866]">
                  <tr><th className="px-4 py-3">Credit Note</th><th className="px-4 py-3">Against Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Refund Mode</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3 text-right">Print</th></tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DC]">
                  {creditNotes.map((cn) => (
                    <tr key={cn.id} className="hover:bg-[#F8F7F4]">
                      <td className="px-4 py-3 font-mono-num font-semibold text-[#14181F]">{cn.credit_note_number}<div className="font-sans font-normal text-[11px] text-[#6E7687]">{formatDateTime(cn.credit_note_date)}</div></td>
                      <td className="px-4 py-3 font-mono-num">{cn.original_invoice_number}</td>
                      <td className="px-4 py-3">{cn.customer_name}</td>
                      <td className="px-4 py-3 uppercase">{cn.refund_method}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-bold text-[#92400E]">{formatINR(cn.total_amount)}</td>
                      <td className="px-4 py-3 text-right"><Button size="sm" variant="outline" leftIcon={Printer} onClick={() => openAuthenticatedPrintWindow(`/credit-notes/${cn.id}/print?format=html`)}>Print</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : sales.length === 0 ? (
        <EmptyState title="No invoices match your filters" description="Complete a counter sale in POS or clear active filters." actionLabel={canSell ? 'Open POS Counter' : undefined} onAction={canSell ? () => navigate('/app/pos') : undefined} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E2DC] bg-[#F8F7F4] text-[#525866]">
                <tr><th className="px-4 py-3">Invoice</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Tender / Status</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3 text-right">Paid / Due</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DC]">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8F7F4]">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => openInvoiceDetails(s.id)} className="font-mono-num font-semibold text-[#0F6B4E] hover:underline cursor-pointer">{s.invoice_number}</button>
                      <div className="text-[11px] text-[#6E7687]">{formatDateTime(s.sale_date)}</div>
                    </td>
                    <td className="px-4 py-3"><div className="font-medium text-[#14181F]">{s.customer_name}</div>{s.customer_phone ? <div className="font-mono-num text-[11px] text-[#6E7687]">{s.customer_phone}</div> : null}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={s.payment_status === 'paid' ? 'success' : s.payment_status === 'partial' ? 'warning' : 'danger'}>{s.payment_status}</Badge>
                        {s.status !== 'completed' ? <Badge variant={s.status === 'cancelled' ? 'danger' : 'warning'}>{s.status}</Badge> : null}
                        <Badge variant="neutral">{s.primary_payment_method}</Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-bold text-[#14181F]">{formatINR(s.grand_total)}</td>
                    <td className="px-4 py-3 text-right font-mono-num">
                      <div className="text-[#0F6B4E]">{formatINR(s.paid_amount)}</div>
                      {Number(s.balance_due) > 0 ? <div className="text-[11px] font-semibold text-[#DC2626]">Due {formatINR(s.balance_due)}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <Button size="sm" variant="outline" leftIcon={Eye} onClick={() => openInvoiceDetails(s.id)}>View</Button>
                        {Number(s.balance_due) > 0 && s.status !== 'cancelled' && canWriteSales ? (
                          <Button size="sm" variant="outline" leftIcon={Wallet} onClick={() => setPaySale(s)}>Pay</Button>
                        ) : null}
                        {s.status !== 'cancelled' && s.status !== 'returned' ? (
                          <Button size="sm" variant="outline" leftIcon={RotateCcw} onClick={async () => { const res = await apiRequest(`/sales/${s.id}`); setReturnSale(res.data); }}>Return</Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <InvoiceDetailDrawer sale={selectedSale} onClose={() => setSelectedSale(null)} canWriteSales={canWriteSales} onRecordPayment={(s) => setPaySale(s)} onStartReturn={(s) => setReturnSale(s)} onCancelInvoice={(s) => setCancelSale(s)} />
      <RecordInvoicePaymentModal sale={paySale} onClose={() => setPaySale(null)} onSaved={(updated) => { dispatch(pushToast({ type: 'success', title: 'Payment recorded', message: updated.change_due > 0 ? `Change due: ${formatINR(updated.change_due)}` : 'Invoice balance updated.' })); setSelectedSale((prev) => (prev ? updated : null)); loadData(); }} />
      <SaleReturnModal sale={returnSale} onClose={() => setReturnSale(null)} onCompleted={(cn) => { dispatch(pushToast({ type: 'success', title: 'Credit note issued', message: `${cn.credit_note_number} created.` })); setSelectedSale(null); loadData(); }} />
      <CancelInvoiceModal sale={cancelSale} onClose={() => setCancelSale(null)} onCancelled={() => { dispatch(pushToast({ type: 'success', title: 'Invoice cancelled', message: 'Stock restored and invoice voided.' })); setSelectedSale(null); loadData(); }} />
    </div>
  );
}

