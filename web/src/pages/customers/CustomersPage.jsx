import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Users, Wallet, Receipt, Plus, Upload, Download,
  Eye, Edit3, CreditCard, CheckCircle2, XCircle,
} from 'lucide-react';
import { Card, CardBody, Badge, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiRequest } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatDateIN } from '../../lib/format';
import { CustomerFormModal, CustomerPaymentModal, CustomerAdjustmentModal } from './CustomerModals';
import { CustomerDetailDrawer } from './CustomerDetailDrawer';
import { CustomerCsvModal, downloadCustomerCsvFile } from './CustomerCsvModal';

export function CustomersPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'customers', 'write');
  const canReadSales = hasUserPermission(user, 'sales', 'read');
  const canAdjustBalance = canWrite && (hasUserPermission(user, 'financials', 'read') || hasUserPermission(user, 'pos', 'approve_restricted'));

  const [summary, setSummary] = useState({});
  const [customers, setCustomers] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [balanceFilter, setBalanceFilter] = useState('');
  const [customerType, setCustomerType] = useState('');
  const [sort, setSort] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [detailId, setDetailId] = useState('');
  const [payCustomer, setPayCustomer] = useState(null);
  const [adjCustomer, setAdjCustomer] = useState(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const act = searchParams.get('action');
    if (act === 'new-customer' && canWrite) {
      setEditingCustomer(null);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
    } else if (act === 'csv-import' && canWrite) {
      setCsvOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, canWrite, setSearchParams]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, listRes] = await Promise.all([
        apiRequest('/customers/summary'),
        apiRequest('/customers', {
          params: {
            page,
            limit: 12,
            search: search || undefined,
            status: statusFilter,
            balance_filter: balanceFilter || undefined,
            customer_type: customerType || undefined,
            sort,
          },
        }),
      ]);
      setSummary(sumRes.data || {});
      setCustomers(listRes.data || []);
      setMeta(listRes.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load customers.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, balanceFilter, customerType, sort]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers, refreshTick]);

  const toggleStatus = async (cust) => {
    const next = cust.status === 'active' ? 'inactive' : 'active';
    try {
      await apiRequest(`/customers/${cust.id}/status`, { method: 'PATCH', body: { status: next } });
      dispatch(pushToast({ type: 'success', title: 'Customer Updated', message: `"${cust.name}" marked ${next}.` }));
      setRefreshTick((t) => t + 1);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Update Failed', message: err.message }));
    }
  };

  const columns = [
    {
      key: 'name',
      header: 'Customer',
      render: (r) => (
        <div>
          <button type="button" onClick={() => setDetailId(r.id)} className="font-semibold text-[#0F6B4E] hover:underline cursor-pointer text-left">
            {r.name}
          </button>
          <div className="text-xs text-[#525866] font-mono-num">{r.phone}{r.email ? ` • ${r.email}` : ''}</div>
        </div>
      ),
    },
    {
      key: 'business',
      header: 'Business / Location',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-[#14181F]">{r.company_name || 'Retail Buyer'}</div>
          <div className="text-[#525866]">{r.gstin ? <span className="font-mono-num">{r.gstin}</span> : ([r.city, r.state].filter(Boolean).join(', ') || '—')}</div>
        </div>
      ),
    },
    { key: 'total_visits', header: 'Visits', align: 'right', render: (r) => <span className="font-mono-num">{r.total_visits}</span> },
    { key: 'total_spent', header: 'Total Spent', align: 'right', render: (r) => <span className="font-mono-num font-semibold">{formatINR(r.total_spent)}</span> },
    {
      key: 'outstanding_balance',
      header: 'Receivable Due',
      align: 'right',
      render: (r) => <span className={`font-mono-num font-semibold ${Number(r.outstanding_balance) > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'}`}>{formatINR(r.outstanding_balance)}</span>,
    },
    { key: 'created_at', header: 'Created', render: (r) => <span className="text-xs text-[#525866]">{formatDateIN(r.created_at)}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={r.status === 'active' ? 'success' : 'neutral'}>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          <Button size="sm" variant="ghost" leftIcon={Eye} onClick={() => setDetailId(r.id)}>History</Button>
          {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => { setEditingCustomer(r); setFormOpen(true); }}>Edit</Button> : null}
          {canWrite && Number(r.outstanding_balance) > 0 ? <Button size="sm" variant="secondary" leftIcon={CreditCard} onClick={() => setPayCustomer(r)}>Pay</Button> : null}
          {canWrite ? <Button size="sm" variant="ghost" leftIcon={r.status === 'active' ? XCircle : CheckCircle2} onClick={() => toggleStatus(r)}>{r.status === 'active' ? 'Deactivate' : 'Activate'}</Button> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Customers & Purchase History</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Manage customer profiles, GST details, purchase history, Khata receivables, and CSV import/export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" leftIcon={Download} onClick={() => downloadCustomerCsvFile(`/customers/export?status=${statusFilter}&search=${encodeURIComponent(search)}`, 'customers-directory.csv')}>
            Export CSV
          </Button>
          {canWrite ? (
            <>
              <Button variant="outline" leftIcon={Upload} onClick={() => setCsvOpen(true)}>Import CSV</Button>
              <Button leftIcon={Plus} onClick={() => { setEditingCustomer(null); setFormOpen(true); }}>Add Customer</Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Customers" value={String(summary.active_customers ?? 0)} subtext={`${summary.total_customers ?? 0} total records`} icon={Users} />
        <StatCard label="Accounts With Dues" value={String(summary.customers_with_dues ?? 0)} subtext="Open Khata balances" icon={Receipt} accent="amber" />
        <StatCard label="Total Receivables" value={formatINR(summary.total_receivables ?? 0)} subtext="Outstanding dues" icon={Wallet} accent="crimson" />
        <StatCard label="Lifetime Revenue" value={formatINR(summary.lifetime_revenue ?? 0)} subtext="Customer sales" icon={Users} accent="blue" />
      </div>

      <Card>
        <CardBody>
          <DataTable
            searchValue={search}
            onSearchChange={(v) => { setSearch(v); setPage(1); }}
            searchPlaceholder="Search name, phone, email, business, or GSTIN..."
            filterSlot={
              <div className="flex w-full sm:w-auto flex-wrap gap-2">
                <div className="w-full sm:w-36"><Select aria-label="Customer status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={[{ value: 'all', label: 'All Statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /></div>
                <div className="w-full sm:w-36"><Select aria-label="Customer balance" value={balanceFilter} onChange={(e) => { setBalanceFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Balances' }, { value: 'due', label: 'Balance Due' }, { value: 'clear', label: 'No Dues' }]} /></div>
                <div className="w-full sm:w-36"><Select aria-label="Customer type" value={customerType} onChange={(e) => { setCustomerType(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Buyers' }, { value: 'retail', label: 'Retail' }, { value: 'business', label: 'Business (GST)' }]} /></div>
                <div className="w-full sm:w-44"><Select aria-label="Sort customers" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'newest', label: 'Newest First' }, { value: 'name_asc', label: 'Name (A–Z)' }, { value: 'spent_desc', label: 'Highest Spend' }, { value: 'balance_desc', label: 'Highest Receivable' }, { value: 'recent_purchase', label: 'Recent Purchase' }]} /></div>
              </div>
            }
            columns={columns}
            rows={customers}
            loading={loading}
            error={error}
            onRetry={loadCustomers}
            page={meta.page}
            totalPages={meta.totalPages}
            totalCount={meta.total}
            onPageChange={setPage}
            emptyTitle="No customers match your filters"
            emptyDescription="Add a customer or import from CSV to track purchase history and GST billing."
          />
        </CardBody>
      </Card>

      <CustomerDetailDrawer key={`${detailId}:${refreshTick}`} customerId={detailId} open={Boolean(detailId)} onClose={() => setDetailId('')} canWrite={canWrite} canAdjustBalance={canAdjustBalance} canReadSales={canReadSales} onEdit={(c) => { setEditingCustomer(c); setFormOpen(true); }} onPay={(c) => setPayCustomer(c)} onAdjust={(c) => setAdjCustomer(c)} />
      <CustomerFormModal open={formOpen} onClose={() => setFormOpen(false)} editingCustomer={editingCustomer} onSaved={() => { dispatch(pushToast({ type: 'success', title: editingCustomer ? 'Customer Updated' : 'Customer Created', message: 'Customer profile saved.' })); setRefreshTick((t) => t + 1); }} />
      <CustomerPaymentModal customer={payCustomer} onClose={() => setPayCustomer(null)} onPaid={() => { dispatch(pushToast({ type: 'success', title: 'Payment Recorded', message: 'Customer receivable updated.' })); setRefreshTick((t) => t + 1); }} />
      <CustomerAdjustmentModal customer={adjCustomer} onClose={() => setAdjCustomer(null)} onAdjusted={() => { dispatch(pushToast({ type: 'success', title: 'Balance Adjusted', message: 'Ledger adjustment recorded.' })); setRefreshTick((t) => t + 1); }} />
      <CustomerCsvModal open={csvOpen} onClose={() => setCsvOpen(false)} onImported={(out) => { dispatch(pushToast({ type: 'success', title: 'CSV Import Complete', message: `Imported ${out.importedCount} customer(s).` })); setRefreshTick((t) => t + 1); }} />
    </div>
  );
}


