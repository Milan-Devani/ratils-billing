import React, { useEffect, useState } from 'react';
import { UserPlus, Save, Wallet, Scale } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiRequest, createIdempotencyKey } from '../../lib/api';
import { formatINR } from '../../lib/format';

const INDIAN_STATES = [
  'Andhra Pradesh', 'Delhi', 'Gujarat', 'Haryana', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Punjab', 'Rajasthan', 'Tamil Nadu',
  'Telangana', 'Uttar Pradesh', 'West Bengal',
];

const EMPTY_FORM = {
  name: '', phone: '', email: '', date_of_birth: '',
  company_name: '', gstin: '', address: '', city: '', state: '',
  pincode: '', credit_limit: '', notes: '',
};

export function CustomerFormModal({ open, onClose, editingCustomer, onSaved }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (editingCustomer) {
      setForm({
        name: editingCustomer.name || '',
        phone: editingCustomer.phone || '',
        email: editingCustomer.email || '',
        date_of_birth: editingCustomer.date_of_birth ? String(editingCustomer.date_of_birth).slice(0, 10) : '',
        company_name: editingCustomer.company_name || '',
        gstin: editingCustomer.gstin || '',
        address: editingCustomer.address || '',
        city: editingCustomer.city || '',
        state: editingCustomer.state || '',
        pincode: editingCustomer.pincode || '',
        credit_limit: editingCustomer.credit_limit ? String(Number(editingCustomer.credit_limit)) : '',
        notes: editingCustomer.notes || '',
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, editingCustomer]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const payload = {
        ...form,
        email: form.email.trim() || null,
        date_of_birth: form.date_of_birth || null,
        credit_limit: form.credit_limit ? Number(form.credit_limit) : 0,
      };
      const res = editingCustomer
        ? await apiRequest(`/customers/${editingCustomer.id}`, { method: 'PUT', body: payload })
        : await apiRequest('/customers', { method: 'POST', body: payload });
      onSaved?.(res.data);
      onClose?.();
    } catch (error) {
      setErr(error.message || 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingCustomer ? `Edit Customer — ${editingCustomer.name}` : 'Add Customer'}
      description="Only name and phone are required. Email, date of birth, address, and GST details are optional."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {err ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">{err}</div> : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input id="cust-name" required autoFocus label="Customer Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Meera Joshi" />
          <Input id="cust-phone" required label="Phone Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10-digit mobile" />
          <Input id="cust-email" type="email" label="Email (Optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="customer@example.com" />
          <Input id="cust-dob" type="date" label="Date of Birth (Optional)" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
          <Input id="cust-company" label="Business Name (Optional)" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="For B2B GST buyers" />
          <Input id="cust-gstin" label="Buyer GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="27AAAAA0000A1Z5" />
          <Input id="cust-address" label="Address (Optional)" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street / Area" />
          <div className="grid grid-cols-2 gap-2">
            <Input id="cust-city" label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Pune" />
            <Input id="cust-pincode" label="Pincode" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} placeholder="411001" />
          </div>
          <Select id="cust-state" label="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
            <option value="">Select State (Optional)</option>
            {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
          <Input id="cust-credit-limit" type="number" min="0" step="1" label="Credit Limit ₹ (Optional)" value={form.credit_limit} onChange={(e) => setForm({ ...form, credit_limit: e.target.value })} placeholder="0" />
        </div>
        <Textarea id="cust-notes" rows={2} label="Customer Notes (Optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Preferences or billing notes..." />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} leftIcon={editingCustomer ? Save : UserPlus}>
            {editingCustomer ? 'Save Customer' : 'Create Customer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomerPaymentModal({ customer, onClose, onPaid }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (customer) {
      setAmount(Number(customer.outstanding_balance || 0) > 0 ? String(Number(customer.outstanding_balance).toFixed(2)) : '');
      setMethod('cash');
      setReference('');
      setNotes('');
      setErr('');
    }
  }, [customer]);

  if (!customer) return null;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest(`/customers/${customer.id}/payments`, {
        method: 'POST',
        body: {
          amount: Number(amount),
          payment_method: method,
          reference,
          notes,
          idempotency_key: createIdempotencyKey('custpay'),
        },
      });
      onPaid?.(res.data);
      onClose();
    } catch (error) {
      setErr(error.message || 'Could not record payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(customer)} onClose={onClose} title={`Receive Payment — ${customer.name}`} description={`Outstanding Receivable: ${formatINR(customer.outstanding_balance)}`} size="sm">
      <form onSubmit={submit} className="space-y-3">
        {err ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">{err}</div> : null}
        <Input id="cust-pay-amount" type="number" step="0.01" min="0.01" required label="Amount Received (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Select id="cust-pay-method" label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="card">Card</option>
          <option value="bank_transfer">Bank Transfer</option>
        </Select>
        {method !== 'cash' ? <Input id="cust-pay-ref" label="Reference / UTR" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional UTR / Auth code" /> : null}
        <Input id="cust-pay-notes" label="Notes (Optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Khata settlement note" />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} leftIcon={Wallet}>Record Payment</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomerAdjustmentModal({ customer, onClose, onAdjusted }) {
  const [adjType, setAdjType] = useState('debit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (customer) {
      setAdjType('debit');
      setAmount('');
      setReason('');
      setErr('');
    }
  }, [customer]);

  if (!customer) return null;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest(`/customers/${customer.id}/adjustments`, {
        method: 'POST',
        body: {
          adjustment_type: adjType,
          amount: Number(amount),
          reason,
          idempotency_key: createIdempotencyKey('custadj'),
        },
      });
      onAdjusted?.(res.data);
      onClose();
    } catch (error) {
      setErr(error.message || 'Balance adjustment failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(customer)} onClose={onClose} title={`Adjust Balance — ${customer.name}`} description={`Current Balance: ${formatINR(customer.outstanding_balance)}. Logged in audit history.`} size="sm">
      <form onSubmit={submit} className="space-y-3">
        {err ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">{err}</div> : null}
        <Select id="cust-adj-type" label="Adjustment Direction" value={adjType} onChange={(e) => setAdjType(e.target.value)}>
          <option value="debit">Debit (+ Increase Customer Receivable Due)</option>
          <option value="credit">Credit (- Reduce / Write-off Receivable Due)</option>
        </Select>
        <Input id="cust-adj-amount" type="number" step="0.01" min="0.01" required label="Adjustment Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input id="cust-adj-reason" required label="Audit Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Prior ledger opening reconciliation" />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} leftIcon={Scale}>Post Adjustment</Button>
        </div>
      </form>
    </Modal>
  );
}

