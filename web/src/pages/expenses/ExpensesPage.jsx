import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Wallet, Plus, Edit3, Trash2, FolderPlus, Paperclip, Calendar, Receipt,
} from 'lucide-react';
import { Card, CardBody, StatCard, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient, apiRequest } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatDateIN } from '../../lib/format';

const EMPTY_EXP = {
  title: '', category_id: '', category_name: '', amount: '',
  payment_method: 'cash', recipient_name: '', reference_number: '',
  expense_date: new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
  attachment_url: '', notes: '',
};

export function ExpensesPage() {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'expenses', 'write');
  const canDelete = hasUserPermission(user, 'expenses', 'delete');

  const [summary, setSummary] = useState({});
  const [categories, setCategories] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingExp, setEditingExp] = useState(null);
  const [form, setForm] = useState(EMPTY_EXP);
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);

  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [deletingExp, setDeletingExp] = useState(null);

  useEffect(() => {
    if (searchParams.get('action') === 'new-expense' && canWrite) {
      setEditingExp(null);
      setForm(EMPTY_EXP);
      setFormOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, canWrite, setSearchParams]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, catRes, listRes] = await Promise.all([
        apiRequest('/expenses/summary'),
        apiRequest('/expenses/categories'),
        apiRequest('/expenses', {
          params: {
            page, limit: 15, search: search || undefined,
            category_id: catFilter || undefined,
            from: fromDate || undefined, to: toDate || undefined,
          },
        }),
      ]);
      setSummary(sumRes.data || {});
      setCategories(catRes.data || []);
      setExpenses(listRes.data?.items || []);
      setFilteredTotal(Number(listRes.data?.totalAmount || 0));
      setMeta(listRes.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load expenses.');
    } finally {
      setLoading(false);
    }
  }, [page, search, catFilter, fromDate, toDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openEdit = (exp) => {
    setEditingExp(exp);
    setFormErr('');
    setForm({
      title: exp.title || '',
      category_id: exp.category_id || '',
      category_name: exp.category_name || '',
      amount: String(Number(exp.amount || 0)),
      payment_method: exp.payment_method || 'cash',
      recipient_name: exp.recipient_name || '',
      reference_number: exp.reference_number || '',
      expense_date: exp.expense_date ? String(exp.expense_date).slice(0, 10) : EMPTY_EXP.expense_date,
      attachment_url: exp.attachment_url || '',
      notes: exp.notes || '',
    });
    setFormOpen(true);
  };

  const handleUploadReceipt = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiClient.post('/uploads', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setForm((prev) => ({ ...prev, attachment_url: res.data?.data?.url || '' }));
      dispatch(pushToast({ type: 'success', title: 'Receipt Attached', message: file.name }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Upload Failed', message: err.message }));
    }
  };

  const submitExpense = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormErr('');
    try {
      const payload = { ...form, amount: Number(form.amount) };
      if (editingExp) await apiRequest(`/expenses/${editingExp.id}`, { method: 'PUT', body: payload });
      else await apiRequest('/expenses', { method: 'POST', body: payload });
      dispatch(pushToast({ type: 'success', title: editingExp ? 'Expense Updated' : 'Expense Recorded', message: 'Net profit ledger updated.' }));
      setFormOpen(false);
      loadData();
    } catch (err) {
      setFormErr(err.message || 'Could not save expense.');
    } finally {
      setSaving(false);
    }
  };

  const submitCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await apiRequest('/expenses/categories', { method: 'POST', body: { name: newCatName, description: newCatDesc } });
      setCategories((prev) => [...prev.filter((c) => c.id !== res.data.id), res.data]);
      setNewCatName('');
      setNewCatDesc('');
      setCatModalOpen(false);
      dispatch(pushToast({ type: 'success', title: 'Category Saved', message: res.data.name }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    }
  };

  const confirmDelete = async () => {
    if (!deletingExp) return;
    try {
      await apiRequest(`/expenses/${deletingExp.id}`, { method: 'DELETE' });
      dispatch(pushToast({ type: 'success', title: 'Expense Deleted', message: `${deletingExp.expense_number} removed.` }));
      setDeletingExp(null);
      loadData();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Delete Failed', message: err.message }));
    }
  };

  const columns = [
    { key: 'expense_number', header: 'Voucher / Date', render: (r) => <div><div className="font-mono-num font-semibold text-[#14181F]">{r.expense_number}</div><div className="text-xs text-[#6E7687]">{formatDateIN(r.expense_date)}</div></div> },
    { key: 'title', header: 'Title & Category', render: (r) => <div><div className="font-medium text-[#14181F]">{r.title}</div><Badge variant="neutral">{r.category_name}</Badge></div> },
    { key: 'recipient_name', header: 'Paid To / Mode', render: (r) => <div className="text-xs"><div className="font-medium text-[#14181F]">{r.recipient_name || '—'}</div><div className="uppercase text-[#6E7687]">{r.payment_method}{r.reference_number ? ` • ${r.reference_number}` : ''}</div></div> },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className="font-mono-num font-bold text-[#B91C1C]">{formatINR(r.amount)}</span> },
    {
      key: 'actions', header: 'Actions', align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          {r.attachment_url ? <a href={r.attachment_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-[#E5E2DC] px-2.5 py-1.5 text-xs text-[#0F6B4E] hover:bg-[#F8F7F4]"><Paperclip className="h-3.5 w-3.5" />Bill</a> : null}
          {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => openEdit(r)}>Edit</Button> : null}
          {canDelete ? <Button size="sm" variant="ghost" leftIcon={Trash2} onClick={() => setDeletingExp(r)}>Delete</Button> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Operating Expenses & Vouchers</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Record rent, electricity, salaries, packaging, and petty-cash vouchers deducted in Net Profit.
          </p>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" leftIcon={FolderPlus} onClick={() => setCatModalOpen(true)}>Add Category</Button>
            <Button leftIcon={Plus} onClick={() => { setEditingExp(null); setForm(EMPTY_EXP); setFormErr(''); setFormOpen(true); }}>Record Expense</Button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Today's Outflow" value={formatINR(summary.today_total ?? 0)} icon={Calendar} accent="amber" />
        <StatCard label="This Month Total" value={formatINR(summary.this_month_total ?? 0)} icon={Wallet} accent="crimson" />
        <StatCard label="Filtered Range Total" value={formatINR(filteredTotal)} icon={Receipt} />
        <StatCard label="Recorded Vouchers" value={String(summary.total_vouchers ?? 0)} subtext={`Lifetime ${formatINR(summary.all_time_total ?? 0)}`} icon={Wallet} accent="blue" />
      </div>

      <Card>
        <CardBody>
          <DataTable
            searchValue={search}
            onSearchChange={(v) => { setSearch(v); setPage(1); }}
            searchPlaceholder="Search voucher no, title, category, or payee..."
            filterSlot={
              <div className="flex w-full sm:w-auto flex-wrap gap-2">
                <div className="w-full sm:w-44">
                  <Select aria-label="Expense category" value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }}>
                    <option value="">All Categories</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </div>
                <Input id="exp-from" type="date" aria-label="From date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="w-36" />
                <Input id="exp-to" type="date" aria-label="To date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="w-36" />
              </div>
            }
            columns={columns}
            rows={expenses}
            loading={loading}
            error={error}
            onRetry={loadData}
            page={meta.page}
            totalPages={meta.totalPages}
            totalCount={meta.total}
            onPageChange={setPage}
            emptyTitle="No expenses recorded in this period"
            emptyDescription="Record shop rent, utility bills, or petty cash vouchers to track accurate Net Profit."
          />
        </CardBody>
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editingExp ? `Edit Expense — ${editingExp.expense_number}` : 'Record Expense Voucher'} size="lg">
        <form onSubmit={submitExpense} className="space-y-3">
          {formErr ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">{formErr}</div> : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input id="exp-title" required autoFocus label="Expense Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Monthly Shop Electricity Bill" />
            <Select id="exp-cat" label="Category" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">Miscellaneous</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Input id="exp-amount" type="number" step="0.01" min="0.01" required label="Amount (₹)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            <Input id="exp-date" type="date" required label="Expense Date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} />
            <Select id="exp-method" label="Payment Mode" value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
            </Select>
            <Input id="exp-recipient" label="Paid To (Optional)" value={form.recipient_name} onChange={(e) => setForm({ ...form, recipient_name: e.target.value })} placeholder="Vendor or staff name" />
            <Input id="exp-ref" label="Bill / UTR Reference (Optional)" value={form.reference_number} onChange={(e) => setForm({ ...form, reference_number: e.target.value })} />
            <div>
              <label htmlFor="exp-file" className="block text-sm font-medium text-[#14181F] mb-1.5">Receipt Attachment (Optional)</label>
              <input id="exp-file" type="file" accept="image/*,.pdf" onChange={handleUploadReceipt} className="block w-full text-xs text-[#525866]" />
            </div>
          </div>
          <Textarea id="exp-notes" rows={2} label="Notes (Optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editingExp ? 'Update Voucher' : 'Save Voucher'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={catModalOpen} onClose={() => setCatModalOpen(false)} title="New Expense Category" size="sm">
        <form onSubmit={submitCategory} className="space-y-3">
          <Input id="new-exp-cat" required autoFocus label="Category Name" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="e.g. Tea & Refreshments" />
          <Input id="new-exp-desc" label="Description (Optional)" value={newCatDesc} onChange={(e) => setNewCatDesc(e.target.value)} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Category</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(deletingExp)} onClose={() => setDeletingExp(null)} onConfirm={confirmDelete} title="Delete Expense Voucher?" description={deletingExp ? `Remove ${deletingExp.expense_number} (${deletingExp.title})?` : ''} confirmLabel="Delete Voucher" />
    </div>
  );
}


