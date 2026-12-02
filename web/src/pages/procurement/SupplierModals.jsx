import React, { useEffect, useState } from 'react';
import { Modal, Drawer } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge, Card } from '../../components/ui/Card';
import { Skeleton, ErrorState } from '../../components/ui/States';
import { apiClient, createIdempotencyKey } from '../../lib/api';
import { formatINR, formatNumber, formatDateIN, cn } from '../../lib/format';

export function SupplierFormModal({ open, onClose, editingSupplier = null, onSaved }) {
  const isEdit = Boolean(editingSupplier);
  const [form, setForm] = useState({
    name: '', contact_person: '', phone: '', email: '', gstin: '',
    address: '', city: '', state: '', payment_terms: 'immediate', opening_balance: '0', notes: '', status: 'active',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setForm({
      name: editingSupplier?.name || '',
      contact_person: editingSupplier?.contact_person || '',
      phone: editingSupplier?.phone || '',
      email: editingSupplier?.email || '',
      gstin: editingSupplier?.gstin || '',
      address: editingSupplier?.address || '',
      city: editingSupplier?.city || '',
      state: editingSupplier?.state || '',
      payment_terms: editingSupplier?.payment_terms || 'immediate',
      opening_balance: '0',
      notes: editingSupplier?.notes || '',
      status: editingSupplier?.status || 'active',
    });
  }, [open, editingSupplier]);

  const setField = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = { ...form, opening_balance: Number(form.opening_balance || 0) };
      if (isEdit) await apiClient.put(`/suppliers/${editingSupplier.id}`, payload);
      else await apiClient.post('/suppliers', payload);
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save supplier.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit Supplier — ${editingSupplier.name}` : 'Add Supplier'} size="lg" preventClose={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="sup-name" label="Supplier / Firm Name" required value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="e.g., Surat Handloom Traders" />
          <Input id="sup-contact" label="Contact Person" value={form.contact_person} onChange={(e) => setField('contact_person', e.target.value)} placeholder="e.g., Arvind Bhai" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input id="sup-phone" label="Phone Number" required value={form.phone} onChange={(e) => setField('phone', e.target.value)} placeholder="9822110099" />
          <Input id="sup-email" label="Email" type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="vendor@firm.in" />
          <Input id="sup-gstin" label="GSTIN (Optional)" value={form.gstin} onChange={(e) => setField('gstin', e.target.value.toUpperCase())} placeholder="24AABCS1429B1Z1" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input id="sup-city" label="City" value={form.city} onChange={(e) => setField('city', e.target.value)} placeholder="Surat" />
          <Input id="sup-state" label="State" value={form.state} onChange={(e) => setField('state', e.target.value)} placeholder="Gujarat" />
          <Select
            id="sup-terms"
            label="Payment Terms"
            value={form.payment_terms}
            onChange={(e) => setField('payment_terms', e.target.value)}
            options={[
              { value: 'immediate', label: 'Immediate / Cash' },
              { value: 'net_7', label: 'Net 7 Days' },
              { value: 'net_15', label: 'Net 15 Days' },
              { value: 'net_30', label: 'Net 30 Days' },
              { value: 'net_45', label: 'Net 45 Days' },
            ]}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="sup-addr" label="Street Address" value={form.address} onChange={(e) => setField('address', e.target.value)} placeholder="Ring Road Textile Market" />
          {!isEdit ? (
            <Input id="sup-open-bal" label="Opening Payable Balance (₹)" type="number" step="0.01" value={form.opening_balance} onChange={(e) => setField('opening_balance', e.target.value)} />
          ) : (
            <Select id="sup-status" label="Status" value={form.status} onChange={(e) => setField('status', e.target.value)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
          )}
        </div>
        <Textarea id="sup-notes" label="Notes" rows={2} value={form.notes} onChange={(e) => setField('notes', e.target.value)} placeholder="Bank/UPI details or dispatch schedule..." />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save Supplier' : 'Create Supplier'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function SupplierPaymentModal({ open, onClose, supplier = null, onPaid }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [idemKey, setIdemKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && supplier) {
      setError('');
      setAmount(Number(supplier.payable_balance) > 0 ? String(supplier.payable_balance) : '');
      setMethod('bank_transfer');
      setReference('');
      setNotes('');
      setPaidAt(new Date().toISOString().slice(0, 10));
      setIdemKey(createIdempotencyKey('sup-pay'));
    }
  }, [open, supplier]);

  if (!supplier) return null;

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiClient.post(`/suppliers/${supplier.id}/payments`, {
        amount: Number(amount),
        payment_method: method,
        reference,
        notes,
        paid_at: paidAt,
        idempotency_key: idemKey,
      });
      onPaid?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Payment could not be recorded.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Pay Supplier — ${supplier.name}`} description={`Outstanding Payable: ${formatINR(supplier.payable_balance || 0)}`} size="md" preventClose={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs text-[#B91C1C]">{error}</div> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="sp-amt" label="Payment Amount (₹)" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input id="sp-date" label="Payment Date" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select id="sp-method" label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value)} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank_transfer', label: 'NEFT / Bank Transfer' }, { value: 'card', label: 'Card' }]} />
          <Input id="sp-ref" label="UTR / Reference #" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g., UTR992201" />
        </div>
        <Input id="sp-notes" label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Voucher or settlement note" />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>Record Payment</Button>
        </div>
      </form>
    </Modal>
  );
}


export function SupplierDetailDrawer({ supplierId, open, onClose, canSeeFinancials = false, canPay = false, onPay }) {
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('statement');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !supplierId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    setTab(canSeeFinancials ? 'statement' : 'products');
    apiClient
      .get(`/suppliers/${supplierId}`)
      .then((res) => { if (active) setDetail(res.data.data); })
      .catch((err) => { if (active) setError(err.message || 'Could not load supplier.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, supplierId, canSeeFinancials]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={detail?.name || 'Supplier Statement'}
      subtitle={detail ? `${detail.phone}${detail.gstin ? ` • ${detail.gstin}` : ' • Unregistered'}` : ''}
      footer={
        canPay && detail && Number(detail.payable_balance) > 0 ? (
          <Button className="w-full" onClick={() => onPay?.(detail)}>
            Record Payment ({formatINR(detail.payable_balance)})
          </Button>
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-44 w-full" /></div>
      ) : error ? (
        <ErrorState message={error} />
      ) : detail ? (
        <div className="space-y-4">
          {canSeeFinancials ? (
            <Card className="grid grid-cols-2 gap-3 p-3.5 bg-[#F8F7F4] text-xs">
              <div><div className="text-[#525866]">Outstanding Payable</div><div className="font-mono-num text-base font-bold text-[#B91C1C]">{formatINR(detail.payable_balance || 0)}</div></div>
              <div><div className="text-[#525866]">Total Purchased</div><div className="font-mono-num text-base font-bold text-[#14181F]">{formatINR(detail.total_purchased || 0)}</div></div>
            </Card>
          ) : null}

          <div className="flex flex-wrap gap-1.5 border-b border-[#E5E2DC] pb-2">
            {[...(canSeeFinancials ? [['statement', 'Account Statement']] : []), ['purchases', 'Purchases'], ['products', 'Products']].map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cn('rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer', tab === k ? 'bg-[#0F6B4E] text-white' : 'bg-[#F2EFE9] text-[#525866]')}>
                {lbl}
              </button>
            ))}
          </div>

          {tab === 'statement' && canSeeFinancials ? (
            <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC] text-xs">
              {(detail.ledger || []).length === 0 ? <p className="p-4 text-[#525866]">No ledger entries yet.</p> : detail.ledger.map((e) => (
                <div key={e.id} className="p-2.5 space-y-0.5">
                  <div className="flex justify-between font-medium"><span className="uppercase">{e.entry_type.replace('_', ' ')} {e.reference_number ? `(${e.reference_number})` : ''}</span><span className="font-mono-num">Bal: {formatINR(e.balance_after)}</span></div>
                  <div className="flex justify-between text-[#525866] font-mono-num"><span>{formatDateIN(e.created_at, true)}</span><span>{Number(e.credit_amount) > 0 ? `+Bill ${formatINR(e.credit_amount)}` : ''} {Number(e.debit_amount) > 0 ? `-Paid ${formatINR(e.debit_amount)}` : ''}</span></div>
                </div>
              ))}
            </div>
          ) : tab === 'purchases' ? (
            <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC] text-xs">
              {(detail.purchases || []).length === 0 ? <p className="p-4 text-[#525866]">No purchases yet.</p> : detail.purchases.map((p) => (
                <div key={p.id} className="p-2.5 flex items-center justify-between gap-2">
                  <div><div className="font-semibold">{p.purchase_number}</div><div className="text-[#525866]">{formatDateIN(p.purchase_date)}</div></div>
                  <div className="text-right"><Badge variant={p.status === 'received' ? 'success' : 'warning'}>{p.status}</Badge>{canSeeFinancials ? <div className="font-mono-num mt-0.5">{formatINR(p.grand_total)}</div> : null}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC] text-xs">
              {(detail.supplied_products || []).length === 0 ? <p className="p-4 text-[#525866]">No supplied products yet.</p> : detail.supplied_products.map((sp) => (
                <div key={sp.variant_id} className="p-2.5 flex justify-between gap-2">
                  <div><div className="font-semibold">{sp.product_name} ({sp.variant_name})</div><div className="font-mono-num text-[#525866]">SKU: {sp.sku} • Recv: {formatNumber(sp.total_received_qty)}</div></div>
                  {canSeeFinancials && sp.last_unit_cost !== undefined ? <div className="text-right font-mono-num"><div>Last Cost</div><strong>{formatINR(sp.last_unit_cost)}</strong></div> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </Drawer>
  );
}

