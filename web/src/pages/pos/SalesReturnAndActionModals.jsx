import React, { useEffect, useState } from 'react';
import { Printer, Download, Receipt, RotateCcw, Ban, Wallet } from 'lucide-react';
import { Drawer, Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { apiRequest } from '../../lib/api';
import { formatINR, formatDateTime } from '../../lib/format';
import { ManagerPinModal, openAuthenticatedPrintWindow } from './PosSharedModals';

export function InvoiceDetailDrawer({ sale, onClose, onRecordPayment, onStartReturn, onCancelInvoice, canWriteSales }) {
  if (!sale) return null;
  const canReturn = sale.status !== 'cancelled' && sale.status !== 'returned';
  const canVoid = sale.status === 'completed' && Number(sale.returned_total || 0) === 0;
  const hasDue = sale.status !== 'cancelled' && Number(sale.balance_due || 0) > 0;

  return (
    <Drawer open={Boolean(sale)} onClose={onClose} title={`Invoice ${sale.invoice_number}`} description={`${sale.customer_name || 'Walk-in Customer'} • ${formatDateTime(sale.sale_date)}`} width="max-w-2xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={sale.status === 'cancelled' ? 'danger' : sale.status === 'completed' ? 'success' : 'warning'}>{sale.status}</Badge>
            <Badge variant={sale.payment_status === 'paid' ? 'success' : sale.payment_status === 'partial' ? 'warning' : 'danger'}>Pay: {sale.payment_status}</Badge>
            <Badge variant="neutral">{sale.is_inter_state ? 'IGST' : 'CGST+SGST'}</Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" leftIcon={Receipt} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/thermal?format=html&width=80mm`)}>80mm</Button>
            <Button size="sm" variant="outline" leftIcon={Printer} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/print?format=html`)}>A4</Button>
            <Button size="sm" variant="outline" leftIcon={Download} onClick={() => openAuthenticatedPrintWindow(`/sales/${sale.id}/pdf`, `${sale.invoice_number}.pdf`)}>PDF</Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#E5E2DC]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
              <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">GST</th><th className="px-3 py-2 text-right">Total</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DC]">
              {(sale.items || []).map((it) => (
                <tr key={it.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-[#14181F]">{it.product_name}{it.variant_name && it.variant_name !== 'Default' ? ` (${it.variant_name})` : ''}</div>
                    <div className="text-[11px] text-[#6E7687]">{it.sku} {Number(it.returned_qty) > 0 ? `• Returned: ${Number(it.returned_qty)}` : ''}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num">{Number(it.quantity)}</td>
                  <td className="px-3 py-2 text-right font-mono-num">{formatINR(it.unit_price)}</td>
                  <td className="px-3 py-2 text-right font-mono-num">{Number(it.gst_rate)}%</td>
                  <td className="px-3 py-2 text-right font-mono-num font-semibold">{formatINR(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-[#E5E2DC] bg-white p-3 text-xs">
          <div><div className="text-[#525866]">Taxable</div><div className="font-mono-num font-semibold">{formatINR(sale.taxable_amount)}</div></div>
          <div><div className="text-[#525866]">GST</div><div className="font-mono-num font-semibold">{formatINR(sale.tax_amount)}</div></div>
          <div><div className="text-[#525866]">Grand Total</div><div className="font-mono-num text-sm font-bold text-[#0F6B4E]">{formatINR(sale.grand_total)}</div></div>
          <div><div className="text-[#525866]">Paid / Due</div><div className="font-mono-num font-semibold">{formatINR(sale.paid_amount)} / <span className="text-[#DC2626]">{formatINR(sale.balance_due)}</span></div></div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E5E2DC] pt-3">
          {hasDue && canWriteSales ? <Button size="sm" leftIcon={Wallet} onClick={() => onRecordPayment(sale)}>Record Balance Payment</Button> : null}
          {canReturn ? <Button size="sm" variant="outline" leftIcon={RotateCcw} onClick={() => onStartReturn(sale)}>Return / Credit Note</Button> : null}
          {canVoid ? <Button size="sm" variant="danger" leftIcon={Ban} onClick={() => onCancelInvoice(sale)}>Void / Cancel Invoice</Button> : null}
        </div>
      </div>
    </Drawer>
  );
}

export function RecordInvoicePaymentModal({ sale, onClose, onSaved }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (sale) {
      setAmount(String(Number(sale.balance_due || 0).toFixed(2)));
      setMethod('cash');
      setReference('');
      setErr('');
    }
  }, [sale]);

  if (!sale) return null;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest(`/sales/${sale.id}/payments`, {
        method: 'POST',
        body: { amount: Number(amount), payment_method: method, reference, idempotency_key: `invpay:${sale.id}:${Date.now()}` },
      });
      onSaved?.(res.data);
      onClose();
    } catch (error) {
      setErr(error.message || 'Payment failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(sale)} onClose={onClose} title={`Settle Balance — ${sale.invoice_number}`} description={`Remaining Balance Due: ${formatINR(sale.balance_due)}`} size="sm">
      <form onSubmit={submit} className="space-y-3">
        {err ? <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{err}</div> : null}
        <Input id="settle-amount" type="number" step="0.01" required label="Amount Received (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Select id="settle-method" label="Payment Mode" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">Cash</option>
          <option value="upi">UPI</option>
          <option value="card">Card (Terminal Auth/Last-4)</option>
          <option value="bank_transfer">Bank Transfer / NEFT</option>
        </Select>
        {method !== 'cash' ? (
          <Input id="settle-ref" label="UTR / Terminal Auth Code" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. UTR409281 / Auth 8821" />
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>Record Settlement</Button>
        </div>
      </form>
    </Modal>
  );
}

export function SaleReturnModal({ sale, onClose, onCompleted }) {
  const [rows, setRows] = useState([]);
  const [refundMethod, setRefundMethod] = useState('cash');
  const [refundReference, setRefundReference] = useState('');
  const [reason, setReason] = useState('Customer return');
  const [approvalToken, setApprovalToken] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (sale) {
      setRows((sale.items || []).map((it) => {
        const remaining = Math.max(0, Number(it.quantity) - Number(it.returned_qty || 0));
        return { sale_item_id: it.id, label: `${it.product_name}${it.variant_name && it.variant_name !== 'Default' ? ` (${it.variant_name})` : ''}`, remaining, qty: 0, condition: 'good', restock: true };
      }));
      setRefundMethod(Number(sale.balance_due) > 0 ? 'credit_adjustment' : 'cash');
      setRefundReference('');
      setReason('Customer return');
      setApprovalToken('');
      setErr('');
    }
  }, [sale]);

  if (!sale) return null;

  const submitReturn = async (overrideToken = approvalToken) => {
    const selected = rows.filter((r) => Number(r.qty) > 0).map((r) => ({
      sale_item_id: r.sale_item_id,
      quantity: Number(r.qty),
      restock_condition: r.condition,
      restock: r.condition === 'good' ? Boolean(r.restock) : false,
    }));
    if (!selected.length) {
      setErr('Enter return quantity for at least one item.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest(`/sales/${sale.id}/returns`, {
        method: 'POST',
        body: { items: selected, refund_method: refundMethod, refund_reference: refundReference, reason, approval_token: overrideToken || undefined, idempotency_key: `cn:${sale.id}:${Date.now()}` },
      });
      onCompleted?.(res.data);
      onClose();
    } catch (error) {
      if (error.code === 'MANAGER_APPROVAL_REQUIRED') setPinOpen(true);
      else setErr(error.message || 'Return failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal open={Boolean(sale)} onClose={onClose} title={`Return / Credit Note — ${sale.invoice_number}`} description="Select return quantities, condition, restock confirmation, and refund mode." size="lg">
        <div className="space-y-3">
          {err ? <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{err}</div> : null}
          <div className="divide-y divide-[#E5E2DC] rounded-xl border border-[#E5E2DC]">
            {rows.map((r, idx) => (
              <div key={r.sale_item_id} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 p-2.5 text-xs">
                <div className="sm:col-span-5">
                  <div className="font-medium text-[#14181F]">{r.label}</div>
                  <div className="text-[#6E7687]">Returnable: <b className="font-mono-num">{r.remaining}</b></div>
                </div>
                <div className="sm:col-span-2">
                  <Input id={`ret-qty-${idx}`} type="number" min="0" max={r.remaining} step="1" disabled={r.remaining <= 0} value={r.qty} onChange={(e) => { const n = [...rows]; n[idx] = { ...r, qty: e.target.value }; setRows(n); }} />
                </div>
                <div className="sm:col-span-3">
                  <Select id={`ret-cond-${idx}`} value={r.condition} onChange={(e) => { const c = e.target.value; const n = [...rows]; n[idx] = { ...r, condition: c, restock: c === 'good' }; setRows(n); }}>
                    <option value="good">Good Condition</option>
                    <option value="damaged">Damaged / Defective</option>
                  </Select>
                </div>
                <label className="sm:col-span-2 flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={r.condition === 'good' && r.restock} disabled={r.condition !== 'good'} onChange={(e) => { const n = [...rows]; n[idx] = { ...r, restock: e.target.checked }; setRows(n); }} />
                  <span>Restock</span>
                </label>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Select id="refund-method" label="Refund Method" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
              <option value="cash">Cash Refund</option>
              <option value="upi">UPI Refund</option>
              <option value="card">Card Reversal</option>
              <option value="credit_adjustment">Adjust Invoice / Khata</option>
            </Select>
            <Input id="refund-reference" label="Refund Reference" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} />
            <Input id="refund-reason" label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button loading={saving} leftIcon={RotateCcw} onClick={() => submitReturn()}>Issue Credit Note</Button>
          </div>
        </div>
      </Modal>
      <ManagerPinModal open={pinOpen} onClose={() => setPinOpen(false)} action="process_return" reasonLabel="Manager approval required to issue return / credit note." onApproved={(ap) => { setApprovalToken(ap.approvalToken); submitReturn(ap.approvalToken); }} />
    </>
  );
}

export function CancelInvoiceModal({ sale, onClose, onCancelled }) {
  const [reason, setReason] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  if (!sale) return null;

  const submitCancel = async (approvalToken = '') => {
    if (!reason.trim()) {
      setErr('Enter a reason for cancelling this invoice.');
      return;
    }
    setSaving(true);
    setErr('');
    try {
      const res = await apiRequest(`/sales/${sale.id}/cancel`, {
        method: 'POST',
        body: { reason: reason.trim(), approval_token: approvalToken || undefined },
      });
      onCancelled?.(res.data);
      onClose();
    } catch (error) {
      if (error.code === 'MANAGER_APPROVAL_REQUIRED') setPinOpen(true);
      else setErr(error.message || 'Cancellation failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal open={Boolean(sale)} onClose={onClose} title={`Void / Cancel Invoice — ${sale.invoice_number}`} description="Restores sold inventory and reverses any unpaid customer Khata balance." size="sm">
        <div className="space-y-3">
          {err ? <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]">{err}</div> : null}
          <Input id="cancel-invoice-reason" required autoFocus label="Cancellation Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Duplicate bill / Wrong item billed" />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>Keep Invoice</Button>
            <Button variant="danger" loading={saving} leftIcon={Ban} onClick={() => submitCancel()}>Confirm Cancel</Button>
          </div>
        </div>
      </Modal>
      <ManagerPinModal open={pinOpen} onClose={() => setPinOpen(false)} action="cancel_invoice" reasonLabel="Manager approval required to void an invoice." onApproved={(ap) => submitCancel(ap.approvalToken)} />
    </>
  );
}
