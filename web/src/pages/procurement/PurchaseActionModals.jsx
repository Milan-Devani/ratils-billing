import React, { useEffect, useState } from 'react';
import { Printer, PackageCheck, CreditCard, RotateCcw, Ban } from 'lucide-react';
import { Modal, Drawer } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge, Card } from '../../components/ui/Card';
import { Skeleton, ErrorState } from '../../components/ui/States';
import { apiClient, createIdempotencyKey } from '../../lib/api';
import { formatINR, formatNumber, formatDateIN } from '../../lib/format';

export function ReceivePurchaseModal({ open, onClose, purchase = null, onReceived }) {
  const [detail, setDetail] = useState(null);
  const [recQtys, setRecQtys] = useState({});
  const [supInvoice, setSupInvoice] = useState('');
  const [notes, setNotes] = useState('');
  const [idemKey, setIdemKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !purchase) return;
    setError('');
    setNotes('');
    setIdemKey(createIdempotencyKey('grn'));
    apiClient.get(`/purchases/${purchase.id}`).then((res) => {
      const d = res.data.data;
      setDetail(d);
      setSupInvoice(d.supplier_invoice_number || '');
      const init = {};
      (d.items || []).forEach((it) => {
        const rem = Math.max(0, Number(it.quantity) - Number(it.received_qty));
        init[it.id] = String(rem);
      });
      setRecQtys(init);
    });
  }, [open, purchase]);

  if (!purchase) return null;

  const handleReceive = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const items = Object.entries(recQtys)
        .map(([purchase_item_id, val]) => ({ purchase_item_id, receive_qty: Number(val || 0) }))
        .filter((x) => x.receive_qty > 0);
      await apiClient.post(`/purchases/${purchase.id}/receive`, {
        supplier_invoice_number: supInvoice || undefined,
        notes,
        idempotency_key: idemKey,
        items,
      });
      onReceived?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not confirm stock receipt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Receive Goods — ${purchase.purchase_number}`} description="Stock updates only for confirmed received quantities inside a single transaction." size="lg" preventClose={saving}>
      <form onSubmit={handleReceive} noValidate className="space-y-4">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="grn-inv" label="Supplier Invoice Number" value={supInvoice} onChange={(e) => setSupInvoice(e.target.value)} placeholder="e.g., INV-2026-881" />
          <Input id="grn-note" label="Receiving Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Carton count / LR number" />
        </div>

        <div className="divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC] bg-[#F8F7F4]/60">
          {(detail?.items || []).map((it) => {
            const rem = Math.max(0, Number(it.quantity) - Number(it.received_qty));
            return (
              <div key={it.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                <div>
                  <div className="font-semibold text-[#14181F]">{it.product_name} ({it.variant_name})</div>
                  <div className="font-mono-num text-[#525866]">
                    SKU: {it.sku} • Ordered: {formatNumber(it.quantity)} • Received: {formatNumber(it.received_qty)} • Remaining: <strong>{formatNumber(rem)}</strong>
                  </div>
                </div>
                <div className="w-32">
                  <Input
                    id={`grn-qty-${it.id}`}
                    aria-label={`Receive qty for ${it.product_name}`}
                    type="number"
                    min="0"
                    max={rem}
                    step="0.001"
                    disabled={rem <= 0}
                    value={recQtys[it.id] ?? '0'}
                    onChange={(e) => setRecQtys((p) => ({ ...p, [it.id]: e.target.value }))}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>Confirm Stock Receipt (GRN)</Button>
        </div>
      </form>
    </Modal>
  );
}

export function PurchasePaymentModal({ open, onClose, purchase = null, onPaid }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('upi');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [idemKey, setIdemKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && purchase) {
      setError('');
      setAmount(String(purchase.balance_due ?? 0));
      setMethod('upi');
      setReference('');
      setNotes('');
      setPaidAt(new Date().toISOString().slice(0, 10));
      setIdemKey(createIdempotencyKey('pur-pay'));
    }
  }, [open, purchase]);

  if (!purchase) return null;

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiClient.post(`/purchases/${purchase.id}/payments`, {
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
      setError(err.message || 'Could not record payment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Pay Purchase — ${purchase.purchase_number}`} description={`Supplier: ${purchase.supplier_name} • Balance Due: ${formatINR(purchase.balance_due)}`} size="md" preventClose={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs text-[#B91C1C]">{error}</div> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="pp-amt" label="Payment Amount (₹)" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input id="pp-date" label="Payment Date" type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select id="pp-method" label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value)} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank_transfer', label: 'NEFT / Bank Transfer' }, { value: 'card', label: 'Card' }]} />
          <Input id="pp-ref" label="Reference / UTR" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g., UTR-88201" />
        </div>
        <Input id="pp-notes" label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Part or full settlement note" />
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>Record Bill Payment</Button>
        </div>
      </form>
    </Modal>
  );
}


export function PurchaseDetailDrawer({ purchaseId, open, onClose, canWrite = false, canPay = false, onReceive, onPay, onPrint, onRefresh, dispatch }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !purchaseId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    apiClient
      .get(`/purchases/${purchaseId}`)
      .then((res) => { if (active) setDetail(res.data.data); })
      .catch((err) => { if (active) setError(err.message || 'Could not load purchase.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, purchaseId]);

  const cancelPo = async () => {
    if (!detail) return;
    try {
      await apiClient.post(`/purchases/${detail.id}/cancel`, { reason: 'Cancelled by staff' });
      onRefresh?.();
      onClose?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const canReceive = canWrite && detail && ['draft', 'ordered', 'partially_received'].includes(detail.status);
  const canSettle = canPay && detail && ['received', 'partially_received', 'returned'].includes(detail.status) && Number(detail.balance_due) > 0;
  const canCancel = canWrite && detail && ['draft', 'ordered'].includes(detail.status) && Number(detail.received_total || 0) === 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={detail?.purchase_number || 'Purchase Details'}
      subtitle={detail ? `${detail.supplier_name} • ${detail.status.replace('_', ' ')}` : ''}
      footer={
        detail ? (
          <div className="flex flex-wrap gap-2">
            {canReceive ? <Button size="sm" leftIcon={PackageCheck} className="flex-1" onClick={() => onReceive?.(detail)}>Receive Stock</Button> : null}
            {canSettle ? <Button size="sm" variant="secondary" leftIcon={CreditCard} className="flex-1" onClick={() => onPay?.(detail)}>Pay Due</Button> : null}
            <Button size="sm" variant="outline" leftIcon={Printer} onClick={() => onPrint?.(detail.id)}>Print</Button>
            {canCancel ? <Button size="sm" variant="danger" leftIcon={Ban} onClick={cancelPo}>Cancel PO</Button> : null}
          </div>
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-44 w-full" /></div>
      ) : error ? (
        <ErrorState message={error} />
      ) : detail ? (
        <div className="space-y-4 text-xs">
          <Card className="p-3.5 bg-[#F8F7F4] space-y-1.5">
            <div className="flex justify-between"><span>Supplier Invoice</span><strong>{detail.supplier_invoice_number || 'Pending'}</strong></div>
            <div className="flex justify-between"><span>Order Total</span><strong className="font-mono-num">{formatINR(detail.grand_total)}</strong></div>
            <div className="flex justify-between"><span>Confirmed Received Value</span><strong className="font-mono-num text-[#0F6B4E]">{formatINR(detail.received_total || 0)}</strong></div>
            <div className="flex justify-between"><span>Paid / Balance Due</span><span className="font-mono-num">{formatINR(detail.paid_amount)} / <strong className="text-[#B91C1C]">{formatINR(detail.balance_due)}</strong></span></div>
          </Card>

          <div>
            <h4 className="font-semibold uppercase tracking-wider text-[#525866]">Items ({detail.items?.length || 0})</h4>
            <div className="mt-1.5 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
              {(detail.items || []).map((it) => (
                <div key={it.id} className="p-2.5 space-y-0.5">
                  <div className="flex justify-between font-semibold text-[#14181F]"><span>{it.product_name} ({it.variant_name})</span><span>{formatINR(it.line_total)}</span></div>
                  <div className="flex justify-between font-mono-num text-[#525866]"><span>SKU: {it.sku} • Cost: {formatINR(it.unit_cost)}</span><span>Ord: {formatNumber(it.quantity)} • Recv: <strong>{formatNumber(it.received_qty)}</strong></span></div>
                </div>
              ))}
            </div>
          </div>

          {(detail.receipts || []).length > 0 ? (
            <div>
              <h4 className="font-semibold uppercase tracking-wider text-[#525866]">Goods Receipts (GRN)</h4>
              <div className="mt-1.5 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
                {detail.receipts.map((g) => (
                  <div key={g.id} className="p-2.5 flex justify-between">
                    <div><div className="font-semibold">{g.receipt_number}</div><div className="text-[#525866]">By {g.received_by_name} • {formatDateIN(g.received_at, true)}</div></div>
                    <strong className="font-mono-num">{formatINR(g.received_value)}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {(detail.payments || []).length > 0 ? (
            <div>
              <h4 className="font-semibold uppercase tracking-wider text-[#525866]">Payment History</h4>
              <div className="mt-1.5 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
                {detail.payments.map((pm) => (
                  <div key={pm.id} className="p-2.5 flex justify-between">
                    <div><div className="font-semibold uppercase">{pm.payment_method} {pm.reference ? `(${pm.reference})` : ''}</div><div className="text-[#525866]">{formatDateIN(pm.paid_at, true)}</div></div>
                    <strong className="font-mono-num text-[#15803D]">{formatINR(pm.amount)}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

