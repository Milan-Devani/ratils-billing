import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Truck, Clock, Wallet, Receipt, Plus, Eye, PackageCheck, CreditCard, Printer } from 'lucide-react';
import { Card, CardBody, Badge, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatDateIN } from '../../lib/format';
import { PurchaseFormModal } from './PurchaseFormModal';
import { ReceivePurchaseModal, PurchasePaymentModal, PurchaseDetailDrawer } from './PurchaseActionModals';

export function PurchasesPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'purchases', 'write');
  const canSeeFinancials = hasUserPermission(user, 'financials', 'read');
  const canPay = canWrite && canSeeFinancials;

  const [summary, setSummary] = useState({});
  const [purchases, setPurchases] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [suppliers, setSuppliers] = useState([]);
  const [variants, setVariants] = useState([]);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [payFilter, setPayFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [receiveTarget, setReceiveTarget] = useState(null);
  const [payTarget, setPayTarget] = useState(null);
  const [detailId, setDetailId] = useState('');

  const loadPurchases = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, listRes, supRes, varRes] = await Promise.all([
        apiClient.get('/purchases/summary'),
        apiClient.get('/purchases', { params: { page, limit: 12, search: search || undefined, status: statusFilter, payment_status: payFilter } }),
        apiClient.get('/suppliers', { params: { limit: 150 } }),
        apiClient.get('/variants', { params: { limit: 200 } }),
      ]);
      setSummary(sumRes.data?.data || {});
      setPurchases(listRes.data?.data || []);
      setMeta(listRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
      setSuppliers(supRes.data?.data || []);
      setVariants(varRes.data?.data || []);
    } catch (err) {
      setError(err.message || 'Could not load purchases.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, payFilter]);

  useEffect(() => {
    loadPurchases();
  }, [loadPurchases]);

  useEffect(() => {
    if (searchParams.get('action') === 'new-po' && canWrite) {
      setFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canWrite, setSearchParams]);

  return renderPurchasesWorkspace({
    summary, purchases, meta, suppliers, variants, setPage, search, setSearch,
    statusFilter, setStatusFilter, payFilter, setPayFilter, loading, error, loadPurchases,
    canWrite, canSeeFinancials, canPay, formOpen, setFormOpen, receiveTarget, setReceiveTarget,
    payTarget, setPayTarget, detailId, setDetailId, dispatch,
  });
}

function buildPurchaseColumns({ canWrite, canSeeFinancials, canPay, setDetailId, setReceiveTarget, setPayTarget, openPrintReceipt }) {
  return [
    { key: 'purchase_number', header: 'PO / Bill #', numeric: true, render: (r) => <div><div className="font-semibold">{r.purchase_number}</div><div className="text-xs text-[#525866]">{r.supplier_invoice_number ? `Inv: ${r.supplier_invoice_number}` : formatDateIN(r.purchase_date)}</div></div> },
    { key: 'supplier_name', header: 'Supplier', render: (r) => <div><div className="font-medium">{r.supplier_name}</div><div className="text-xs text-[#525866]">{r.supplier_phone}</div></div> },
    { key: 'status', header: 'Receiving Status', render: (r) => <Badge variant={r.status === 'received' ? 'success' : r.status === 'partially_received' ? 'warning' : r.status === 'cancelled' ? 'danger' : 'info'}>{r.status.replace('_', ' ')}</Badge> },
    ...(canSeeFinancials ? [
      { key: 'grand_total', header: 'Order / Recv Total', align: 'right', numeric: true, render: (r) => <div><div>{formatINR(r.grand_total)}</div><div className="text-xs text-[#525866]">Recv: {formatINR(r.received_total || 0)}</div></div> },
      { key: 'payment_status', header: 'Payment', render: (r) => <div><Badge variant={r.payment_status === 'paid' ? 'success' : r.payment_status === 'partial' ? 'warning' : 'danger'}>{r.payment_status}</Badge>{Number(r.balance_due) > 0 ? <div className="font-mono-num text-xs text-[#B91C1C] mt-0.5">Due {formatINR(r.balance_due)}</div> : null}</div> },
    ] : []),
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => {
        const canReceive = canWrite && ['draft', 'ordered', 'partially_received'].includes(r.status);
        const canSettle = canPay && ['received', 'partially_received', 'returned'].includes(r.status) && Number(r.balance_due) > 0;
        return (
          <div className="inline-flex flex-wrap justify-end gap-1.5">
            <Button size="sm" variant="ghost" leftIcon={Eye} onClick={() => setDetailId(r.id)}>Details</Button>
            {canReceive ? <Button size="sm" leftIcon={PackageCheck} onClick={() => setReceiveTarget(r)}>Receive</Button> : null}
            {canSettle ? <Button size="sm" variant="secondary" leftIcon={CreditCard} onClick={() => setPayTarget(r)}>Pay</Button> : null}
            <Button size="sm" variant="outline" leftIcon={Printer} onClick={() => openPrintReceipt(r.id)}>Print</Button>
          </div>
        );
      },
    },
  ];
}


function renderPurchasesWorkspace(ctx) {
  const {
    summary, purchases, meta, suppliers, variants, setPage, search, setSearch,
    statusFilter, setStatusFilter, payFilter, setPayFilter, loading, error, loadPurchases,
    canWrite, canSeeFinancials, canPay, formOpen, setFormOpen, receiveTarget, setReceiveTarget,
    payTarget, setPayTarget, detailId, setDetailId, dispatch,
  } = ctx;

  const openPrintReceipt = async (id) => {
    try {
      const res = await apiClient.get(`/purchases/${id}/print`, { responseType: 'text' });
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'text/html' }));
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Print Error', message: err.message }));
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Purchases & Stock Receiving</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Create purchase orders, confirm partial or full goods receipts (GRN), and settle supplier bills.
          </p>
        </div>
        {canWrite ? (
          <Button leftIcon={Plus} onClick={() => setFormOpen(true)}>Create Purchase</Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Purchase Orders & Bills" value={String(summary.total_records ?? 0)} subtext="Total procurement docs" icon={Truck} />
        <StatCard label="Pending Stock Receipt" value={String(summary.open_orders_count ?? 0)} subtext="Draft / Ordered / Partial POs" icon={Clock} accent="amber" />
        {canSeeFinancials ? (
          <>
            <StatCard label="Received Stock Value" value={formatINR(summary.total_received_value ?? 0)} subtext={`${summary.unpaid_bills_count ?? 0} open bills`} icon={Receipt} accent="blue" />
            <StatCard label="Unpaid Bill Balance" value={formatINR(summary.total_balance_due ?? 0)} subtext="Due on received stock" icon={Wallet} accent="crimson" />
          </>
        ) : null}
      </div>

      <Card>
        <CardBody>
          <DataTable
            searchValue={search}
            onSearchChange={(v) => { setSearch(v); setPage(1); }}
            searchPlaceholder="Search PO #, supplier invoice #, or supplier name..."
            filterSlot={
              <div className="flex w-full sm:w-auto flex-wrap gap-2">
                <div className="w-full sm:w-44">
                  <Select
                    aria-label="Purchase status"
                    value={statusFilter}
                    onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                    options={[
                      { value: 'all', label: 'All Order Statuses' },
                      { value: 'draft', label: 'Draft PO' },
                      { value: 'ordered', label: 'Ordered (Pending)' },
                      { value: 'partially_received', label: 'Partially Received' },
                      { value: 'received', label: 'Fully Received' },
                      { value: 'returned', label: 'Returned' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ]}
                  />
                </div>
                {canSeeFinancials ? (
                  <div className="w-full sm:w-40">
                    <Select aria-label="Payment status" value={payFilter} onChange={(e) => { setPayFilter(e.target.value); setPage(1); }} options={[{ value: 'all', label: 'All Payments' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'partial', label: 'Partially Paid' }, { value: 'paid', label: 'Paid' }]} />
                  </div>
                ) : null}
              </div>
            }
            columns={buildPurchaseColumns({ canWrite, canSeeFinancials, canPay, setDetailId, setReceiveTarget, setPayTarget, openPrintReceipt })}
            rows={purchases}
            loading={loading}
            error={error}
            onRetry={loadPurchases}
            page={meta.page}
            totalPages={meta.totalPages}
            totalCount={meta.total}
            onPageChange={setPage}
            emptyTitle="No purchase orders or bills yet"
            emptyDescription="Create a purchase order or direct inward bill to receive stock."
          />
        </CardBody>
      </Card>

      <PurchaseFormModal open={formOpen} onClose={() => setFormOpen(false)} suppliers={suppliers} variants={variants} canPay={canPay} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Purchase Saved', message: 'Procurement record created.' })); loadPurchases(); }} />
      <ReceivePurchaseModal open={Boolean(receiveTarget)} onClose={() => setReceiveTarget(null)} purchase={receiveTarget} onReceived={() => { dispatch(pushToast({ type: 'success', title: 'Stock Received', message: 'Inventory & GRN updated.' })); loadPurchases(); }} />
      <PurchasePaymentModal open={Boolean(payTarget)} onClose={() => setPayTarget(null)} purchase={payTarget} onPaid={() => { dispatch(pushToast({ type: 'success', title: 'Payment Saved', message: 'Purchase balance updated.' })); loadPurchases(); }} />
      <PurchaseDetailDrawer purchaseId={detailId} open={Boolean(detailId)} onClose={() => setDetailId('')} canWrite={canWrite} canPay={canPay} onReceive={(p) => { setDetailId(''); setReceiveTarget(p); }} onPay={(p) => { setDetailId(''); setPayTarget(p); }} onPrint={openPrintReceipt} onRefresh={loadPurchases} dispatch={dispatch} />
    </div>
  );
}

