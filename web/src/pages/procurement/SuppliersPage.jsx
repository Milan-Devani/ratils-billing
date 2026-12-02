import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Building2, Wallet, Receipt, Plus, Eye, Edit3, CreditCard, CheckCircle2, XCircle } from 'lucide-react';
import { Card, CardBody, Badge, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR } from '../../lib/format';
import { SupplierFormModal, SupplierPaymentModal, SupplierDetailDrawer } from './SupplierModals';

export function SuppliersPage() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'suppliers', 'write');
  const canSeeFinancials = hasUserPermission(user, 'financials', 'read');
  const canPay = canWrite && canSeeFinancials;

  const [summary, setSummary] = useState({});
  const [suppliers, setSuppliers] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [balanceFilter, setBalanceFilter] = useState('');
  const [sort, setSort] = useState('name_asc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingSup, setEditingSup] = useState(null);
  const [detailId, setDetailId] = useState('');
  const [paySupplier, setPaySupplier] = useState(null);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, listRes] = await Promise.all([
        apiClient.get('/suppliers/summary'),
        apiClient.get('/suppliers', {
          params: {
            page, limit: 12, search: search || undefined,
            status: statusFilter, balance_filter: balanceFilter || undefined, sort,
          },
        }),
      ]);
      setSummary(sumRes.data?.data || {});
      setSuppliers(listRes.data?.data || []);
      setMeta(listRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load suppliers.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, balanceFilter, sort]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const toggleStatus = async (sup) => {
    const next = sup.status === 'active' ? 'inactive' : 'active';
    try {
      await apiClient.patch(`/suppliers/${sup.id}/status`, { status: next });
      dispatch(pushToast({ type: 'success', title: 'Supplier Updated', message: `"${sup.name}" marked ${next}.` }));
      loadSuppliers();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Update Failed', message: err.message }));
    }
  };

  return renderSuppliersWorkspace({
    summary, suppliers, meta, page, setPage, search, setSearch, statusFilter, setStatusFilter,
    balanceFilter, setBalanceFilter, sort, setSort, loading, error, loadSuppliers,
    canWrite, canSeeFinancials, canPay, formOpen, setFormOpen, editingSup, setEditingSup,
    detailId, setDetailId, paySupplier, setPaySupplier, toggleStatus, dispatch,
  });
}

function buildSupplierColumns({ canWrite, canSeeFinancials, canPay, setDetailId, setEditingSup, setFormOpen, setPaySupplier, toggleStatus }) {
  return [
    { key: 'name', header: 'Supplier', render: (r) => <div><div className="font-semibold text-[#14181F]">{r.name}</div><div className="text-xs text-[#525866]">{r.contact_person || '—'} • {r.phone}</div></div> },
    { key: 'gstin', header: 'GSTIN / City', render: (r) => <div className="text-xs"><div className="font-mono-num">{r.gstin || 'Unregistered'}</div><div className="text-[#525866]">{r.city || '—'}{r.state ? `, ${r.state}` : ''}</div></div> },
    { key: 'payment_terms', header: 'Terms', render: (r) => <Badge variant="neutral" className="uppercase">{String(r.payment_terms || 'immediate').replace('_', ' ')}</Badge> },
    ...(canSeeFinancials ? [{ key: 'payable_balance', header: 'Payable Due', align: 'right', numeric: true, render: (r) => <span className={Number(r.payable_balance) > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#15803D]'}>{formatINR(r.payable_balance)}</span> }] : []),
    { key: 'status', header: 'Status', render: (r) => <Badge variant={r.status === 'active' ? 'success' : 'neutral'}>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          <Button size="sm" variant="ghost" leftIcon={Eye} onClick={() => setDetailId(r.id)}>Statement</Button>
          {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => { setEditingSup(r); setFormOpen(true); }}>Edit</Button> : null}
          {canPay && Number(r.payable_balance) > 0 ? <Button size="sm" variant="secondary" leftIcon={CreditCard} onClick={() => setPaySupplier(r)}>Pay</Button> : null}
          {canWrite ? <Button size="sm" variant="ghost" leftIcon={r.status === 'active' ? XCircle : CheckCircle2} onClick={() => toggleStatus(r)}>{r.status === 'active' ? 'Deactivate' : 'Activate'}</Button> : null}
        </div>
      ),
    },
  ];
}


function renderSuppliersWorkspace(ctx) {
  const {
    summary, suppliers, meta, setPage, search, setSearch, statusFilter, setStatusFilter,
    balanceFilter, setBalanceFilter, sort, setSort, loading, error, loadSuppliers,
    canWrite, canSeeFinancials, canPay, formOpen, setFormOpen, editingSup, setEditingSup,
    detailId, setDetailId, paySupplier, setPaySupplier, toggleStatus, dispatch,
  } = ctx;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Suppliers & Vendor Accounts</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Manage wholesalers, GSTINs, supplied product history, payables, and account statements.
          </p>
        </div>
        {canWrite ? (
          <Button leftIcon={Plus} onClick={() => { setEditingSup(null); setFormOpen(true); }}>Add Supplier</Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Suppliers" value={String(summary.active_suppliers ?? 0)} subtext={`${summary.total_suppliers ?? 0} total vendors`} icon={Building2} />
        {canSeeFinancials ? (
          <>
            <StatCard label="Vendors With Dues" value={String(summary.suppliers_with_dues ?? 0)} subtext="Open payable accounts" icon={Receipt} accent="amber" />
            <StatCard label="Outstanding Payables" value={formatINR(summary.total_payables ?? 0)} subtext="Total supplier dues" icon={Wallet} accent="crimson" />
            <StatCard label="Lifetime Purchases" value={formatINR(summary.lifetime_purchases ?? 0)} subtext="Confirmed received stock" icon={Building2} accent="blue" />
          </>
        ) : null}
      </div>

      <Card>
        <CardBody>
          <DataTable
            searchValue={search}
            onSearchChange={(v) => { setSearch(v); setPage(1); }}
            searchPlaceholder="Search supplier name, phone, GSTIN, or contact..."
            filterSlot={
              <div className="flex w-full sm:w-auto flex-wrap gap-2">
                <div className="w-full sm:w-36">
                  <Select aria-label="Supplier status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={[{ value: 'all', label: 'All Statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
                </div>
                {canSeeFinancials ? (
                  <div className="w-full sm:w-40">
                    <Select aria-label="Balance filter" value={balanceFilter} onChange={(e) => { setBalanceFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Balances' }, { value: 'due', label: 'Payable Due' }, { value: 'clear', label: 'Settled' }]} />
                  </div>
                ) : null}
                <div className="w-full sm:w-44">
                  <Select aria-label="Sort suppliers" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'name_asc', label: 'Name (A–Z)' }, { value: 'payable_desc', label: 'Highest Payable' }, { value: 'purchased_desc', label: 'Most Purchased' }, { value: 'newest', label: 'Newest' }]} />
                </div>
              </div>
            }
            columns={buildSupplierColumns({ canWrite, canSeeFinancials, canPay, setDetailId, setEditingSup, setFormOpen, setPaySupplier, toggleStatus })}
            rows={suppliers}
            loading={loading}
            error={error}
            onRetry={loadSuppliers}
            page={meta.page}
            totalPages={meta.totalPages}
            totalCount={meta.total}
            onPageChange={setPage}
            emptyTitle="No suppliers found"
            emptyDescription="Add wholesale vendors to create purchase orders and track supplier payables."
          />
        </CardBody>
      </Card>

      <SupplierFormModal open={formOpen} onClose={() => setFormOpen(false)} editingSupplier={editingSup} onSaved={() => { dispatch(pushToast({ type: 'success', title: editingSup ? 'Supplier Updated' : 'Supplier Added', message: 'Vendor directory updated.' })); loadSuppliers(); }} />
      <SupplierPaymentModal open={Boolean(paySupplier)} onClose={() => setPaySupplier(null)} supplier={paySupplier} onPaid={() => { dispatch(pushToast({ type: 'success', title: 'Payment Recorded', message: 'Supplier payable balance updated.' })); loadSuppliers(); }} />
      <SupplierDetailDrawer supplierId={detailId} open={Boolean(detailId)} onClose={() => setDetailId('')} canSeeFinancials={canSeeFinancials} canPay={canPay} onPay={(sup) => { setDetailId(''); setPaySupplier(sup); }} />
    </div>
  );
}

