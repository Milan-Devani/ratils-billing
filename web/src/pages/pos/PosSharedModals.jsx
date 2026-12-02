import React, { useState } from 'react';
import { ShieldCheck, UserPlus, Printer, Download, CheckCircle2, Layers, Receipt } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { apiRequest, getAuthToken } from '../../lib/api';
import { formatINR } from '../../lib/format';

export async function openAuthenticatedPrintWindow(apiPath, fallbackFilename = 'document.html') {
  const token = getAuthToken();
  const res = await fetch(`/api/v1${apiPath}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Unable to generate printable document.');
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return;
  }
  const html = await res.text();
  const win = window.open('', '_blank', 'width=900,height=760');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
}

export function ManagerPinModal({ open, onClose, action = 'discount_override', reasonLabel = '', onApproved }) {
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!pin.trim()) {
      setErr('Enter Manager or Owner PIN.');
      return;
    }
    setLoading(true);
    setErr('');
    try {
      const res = await apiRequest('/auth/verify-manager-pin', {
        method: 'POST',
        body: { pin: pin.trim(), action, reason: reason.trim() || reasonLabel || 'POS Override' },
      });
      setPin('');
      setReason('');
      onApproved?.(res.data);
      onClose?.();
    } catch (error) {
      setErr(error.message || 'Invalid Manager PIN.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Manager / Owner PIN Approval" description={reasonLabel || 'Authorization required for this POS override.'} size="sm">
      <form onSubmit={handleVerify} className="space-y-3.5">
        {err ? <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{err}</div> : null}
        <Input
          id="manager-pin-input"
          autoFocus
          type="password"
          inputMode="numeric"
          label="Manager / Owner 4–8 Digit PIN"
          placeholder="Enter PIN..."
          value={pin}
          onChange={(e) => setPin(e.target.value)}
        />
        <Input
          id="manager-pin-reason"
          label="Override Note (Optional)"
          placeholder="e.g. Loyal customer festival discount"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={loading} leftIcon={ShieldCheck}>Approve Override</Button>
        </div>
      </form>
    </Modal>
  );
}


export function InlineCustomerModal({ open, onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', company_name: '', gstin: '', state: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest('/customers', {
        method: 'POST',
        body: { ...form, email: form.email.trim() || null },
      });
      setForm({ name: '', phone: '', email: '', company_name: '', gstin: '', state: '', notes: '' });
      onCreated?.(res.data);
      onClose?.();
    } catch (error) {
      setErr(error.message || 'Could not create customer.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Quick Add Customer" description="Add buyer details for GST billing, partial payment, or purchase history." size="md">
      <form onSubmit={handleSave} className="space-y-3.5">
        {err ? <div role="alert" className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{err}</div> : null}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input id="pos-cust-name" required autoFocus label="Customer Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Rajesh Sharma" />
          <Input id="pos-cust-phone" required label="Mobile Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10-digit mobile" />
          <Input id="pos-cust-email" type="email" label="Email (Optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Optional email" />
          <Input id="pos-cust-company" label="Business Name (Optional)" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} placeholder="Optional firm name" />
          <Input id="pos-cust-gstin" label="Buyer GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="27AAAAA0000A1Z5" />
          <Select id="pos-cust-state" label="State / Place of Supply" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
            <option value="">Same as Shop State</option>
            <option value="Maharashtra">Maharashtra</option>
            <option value="Gujarat">Gujarat</option>
            <option value="Karnataka">Karnataka</option>
            <option value="Delhi">Delhi</option>
            <option value="Tamil Nadu">Tamil Nadu</option>
            <option value="Uttar Pradesh">Uttar Pradesh</option>
          </Select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} leftIcon={UserPlus}>Save & Select</Button>
        </div>
      </form>
    </Modal>
  );
}

export function VariantPickerModal({ product, onClose, onSelectVariant }) {
  if (!product) return null;
  const variants = (product.variants || []).filter((v) => v.status === 'active');
  return (
    <Modal open={Boolean(product)} onClose={onClose} title={`Select Variant — ${product.name}`} description="Pick the exact size, pack, or shade to add to the bill." size="md">
      <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
        {variants.map((v) => {
          const outOfStock = product.track_inventory && !product.allow_negative_stock && Number(v.stock_qty) <= 0;
          return (
            <button
              key={v.id}
              type="button"
              disabled={outOfStock}
              onClick={() => {
                onSelectVariant({ ...v, product_name: product.name, gst_rate: v.gst_rate_override ?? product.gst_rate, tax_inclusive: product.tax_inclusive, track_inventory: product.track_inventory, allow_negative_stock: product.allow_negative_stock });
                onClose();
              }}
              className="flex w-full min-h-14 items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F8F7F4] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <div>
                <div className="flex items-center gap-2 font-medium text-sm text-[#14181F]">
                  <Layers className="h-4 w-4 text-[#0F6B4E]" />
                  <span>{v.variant_name || 'Default'}</span>
                  <span className="font-mono-num text-xs text-[#6E7687]">{v.sku}</span>
                </div>
                <div className="mt-0.5 text-xs text-[#525866]">Stock: <span className="font-mono-num font-semibold">{Number(v.stock_qty)}</span> {product.unit_code || 'pcs'}</div>
              </div>
              <div className="text-right">
                <div className="font-mono-num text-sm font-bold text-[#0F6B4E]">{formatINR(v.selling_price)}</div>
                {outOfStock ? <Badge variant="danger">Out of Stock</Badge> : <Badge variant="success">Add +</Badge>}
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

export function InvoiceSuccessModal({ sale, onClose }) {
  if (!sale) return null;
  return (
    <Modal open={Boolean(sale)} onClose={onClose} title="Sale Completed Successfully" description={`Invoice ${sale.invoice_number} saved and stock updated.`} size="md">
      <div className="space-y-4">
        <div className="rounded-xl border border-[#0F6B4E]/25 bg-[#EAF5F0] p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-semibold text-[#0F6B4E]">
              <CheckCircle2 className="h-5 w-5" />
              {sale.invoice_number}
            </span>
            <Badge variant={sale.payment_status === 'paid' ? 'success' : 'warning'}>{String(sale.payment_status).toUpperCase()}</Badge>
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#0F6B4E]/15 pt-3 text-xs">
            <div><div className="text-[#525866]">Grand Total</div><div className="font-mono-num text-base font-bold text-[#14181F]">{formatINR(sale.grand_total)}</div></div>
            <div><div className="text-[#525866]">Amount Paid</div><div className="font-mono-num text-base font-semibold text-[#0F6B4E]">{formatINR(sale.paid_amount)}</div></div>
            <div><div className="text-[#525866]">Change Due</div><div className="font-mono-num text-base font-bold text-[#B7791F]">{formatINR(sale.change_returned || 0)}</div></div>
            <div><div className="text-[#525866]">Balance Due</div><div className="font-mono-num text-base font-semibold text-[#DC2626]">{formatINR(sale.balance_due || 0)}</div></div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Button variant="outline" leftIcon={Receipt} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/thermal?format=html&width=80mm`)}>
            Thermal 80mm
          </Button>
          <Button variant="outline" leftIcon={Printer} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/print?format=html`)}>
            Print A4 Invoice
          </Button>
          <Button variant="outline" leftIcon={Download} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/pdf`, `${sale.invoice_number}.pdf`)}>
            Download PDF
          </Button>
        </div>

        <div className="flex justify-end pt-1">
          <Button onClick={onClose} autoFocus>Start Next Sale</Button>
        </div>
      </div>
    </Modal>
  );
}
