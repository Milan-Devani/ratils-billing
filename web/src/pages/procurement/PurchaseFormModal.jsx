import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiClient, createIdempotencyKey } from '../../lib/api';
import { formatINR } from '../../lib/format';

export function PurchaseFormModal({ open, onClose, suppliers = [], variants = [], canPay = false, onSaved }) {
  const [supplierId, setSupplierId] = useState('');
  const [mode, setMode] = useState('ordered'); // 'draft' | 'ordered' | 'receive_now'
  const [supInvoice, setSupInvoice] = useState('');
  const [supInvDate, setSupInvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [discountAmount, setDiscountAmount] = useState('0');
  const [freightCharges, setFreightCharges] = useState('0');
  const [otherCharges, setOtherCharges] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [payMethod, setPayMethod] = useState('bank_transfer');
  const [payRef, setPayRef] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([]);
  const [idemKey, setIdemKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setSupplierId(suppliers[0]?.id || '');
    setMode('ordered');
    setSupInvoice('');
    setSupInvDate(new Date().toISOString().slice(0, 10));
    setDiscountAmount('0');
    setFreightCharges('0');
    setOtherCharges('0');
    setPaidAmount('0');
    setPayMethod('bank_transfer');
    setPayRef('');
    setNotes('');
    setIdemKey(createIdempotencyKey('pur'));
    const v0 = variants[0];
    setLines([
      {
        variant_id: v0?.id || '',
        quantity: '5',
        unit_cost: String(v0?.purchase_price ?? 100),
        discount_amount: '0',
        gst_rate: String(v0?.effective_gst_rate ?? v0?.product_gst_rate ?? 5),
      },
    ]);
  }, [open, suppliers, variants]);

  const totals = useMemo(() => {
    let sub = 0, lineDisc = 0, tax = 0;
    for (const l of lines) {
      const q = Math.max(0, Number(l.quantity || 0));
      const c = Math.max(0, Number(l.unit_cost || 0));
      const d = Math.max(0, Number(l.discount_amount || 0));
      const g = Math.max(0, Number(l.gst_rate || 0));
      const gross = q * c;
      const txBase = Math.max(0, gross - d);
      sub += gross;
      lineDisc += d;
      tax += (txBase * g) / 100;
    }
    const hdrDisc = Math.max(0, Number(discountAmount || 0));
    const fr = Math.max(0, Number(freightCharges || 0));
    const oth = Math.max(0, Number(otherCharges || 0));
    const grand = Math.round(Math.max(0, sub - lineDisc - hdrDisc) + tax + fr + oth);
    return { sub, disc: lineDisc + hdrDisc, tax, charges: fr + oth, grand };
  }, [lines, discountAmount, freightCharges, otherCharges]);

  return renderPurchaseFormBody({
    open, onClose, suppliers, variants, canPay, onSaved,
    supplierId, setSupplierId, mode, setMode, supInvoice, setSupInvoice, supInvDate, setSupInvDate,
    discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
    paidAmount, setPaidAmount, payMethod, setPayMethod, payRef, setPayRef, notes, setNotes,
    lines, setLines, idemKey, totals, saving, setSaving, error, setError,
  });
}

function renderPurchaseFormBody(p) {
  const {
    open, onClose, suppliers, variants, canPay, onSaved,
    supplierId, setSupplierId, mode, setMode, supInvoice, setSupInvoice, supInvDate, setSupInvDate,
    discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
    paidAmount, setPaidAmount, payMethod, payRef, notes, setNotes,
    lines, setLines, idemKey, totals, saving, setSaving, error, setError,
  } = p;

  const setLine = (idx, k, v) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [k]: v } : l)));

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const receiveNow = mode === 'receive_now';
      await apiClient.post('/purchases', {
        supplier_id: supplierId,
        status: receiveNow ? 'received' : mode,
        receive_now: receiveNow,
        supplier_invoice_number: supInvoice,
        supplier_invoice_date: supInvDate || null,
        discount_amount: Number(discountAmount || 0),
        freight_charges: Number(freightCharges || 0),
        other_charges: Number(otherCharges || 0),
        paid_amount: receiveNow && canPay ? Number(paidAmount || 0) : 0,
        payment_method: payMethod,
        payment_reference: payRef,
        notes,
        idempotency_key: idemKey,
        items: lines.map((l) => ({
          variant_id: l.variant_id,
          quantity: Number(l.quantity),
          unit_cost: Number(l.unit_cost),
          discount_amount: Number(l.discount_amount || 0),
          gst_rate: Number(l.gst_rate || 0),
        })),
      });
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save purchase.');
    } finally {
      setSaving(false);
    }
  };

  return renderPurchaseFormMarkup({
    open, onClose, suppliers, variants, canPay,
    supplierId, setSupplierId, mode, setMode, supInvoice, setSupInvoice, supInvDate, setSupInvDate,
    discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
    paidAmount, setPaidAmount, notes, setNotes, lines, setLines, setLine, totals, saving, error, onSubmit,
  });
}


function renderPurchaseFormMarkup(p) {
  const {
    open, onClose, suppliers, variants, canPay,
    supplierId, setSupplierId, mode, setMode, supInvoice, setSupInvoice, supInvDate, setSupInvDate,
    discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
    paidAmount, setPaidAmount, notes, setNotes, lines, setLines, setLine, totals, saving, error, onSubmit,
  } = p;

  const supOpts = suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.phone})` }));
  const varOpts = variants.map((v) => ({ value: v.id, label: `${v.product_name} (${v.variant_name}) — ${v.sku}` }));

  return (
    <Modal open={open} onClose={onClose} title="Create Purchase Order / Purchase Bill" size="xl" preventClose={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Select id="pur-sup" label="Supplier" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} options={supOpts} wrapperClassName="sm:col-span-2" />
          <Select
            id="pur-mode"
            label="Workflow Mode"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            options={[
              { value: 'ordered', label: 'Purchase Order (Receive Later)' },
              { value: 'draft', label: 'Save as Draft PO' },
              { value: 'receive_now', label: 'Direct Bill (Receive Now)' },
            ]}
          />
          <Input id="pur-inv" label="Supplier Invoice #" value={supInvoice} onChange={(e) => setSupInvoice(e.target.value)} placeholder="e.g., SHT-2026-88" />
        </div>

        {renderPurchaseLinesAndFooter({
          variants, varOpts, canPay, mode, supInvDate, setSupInvDate,
          discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
          paidAmount, setPaidAmount, notes, setNotes, lines, setLines, setLine, totals, saving, onClose,
        })}
      </form>
    </Modal>
  );
}


function renderPurchaseLinesAndFooter({
  variants, varOpts, canPay, mode, supInvDate, setSupInvDate,
  discountAmount, setDiscountAmount, freightCharges, setFreightCharges, otherCharges, setOtherCharges,
  paidAmount, setPaidAmount, notes, setNotes, lines, setLines, setLine, totals, saving, onClose,
}) {
  return (
    <>
      <div className="space-y-2 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase text-[#525866]">Line Items</span>
          <Button size="sm" variant="outline" leftIcon={Plus} onClick={() => setLines((prev) => [...prev, { variant_id: varOpts[0]?.value || '', quantity: '1', unit_cost: '100', discount_amount: '0', gst_rate: '5' }])}>Add Item</Button>
        </div>
        {lines.map((l, idx) => (
          <div key={idx} className="grid grid-cols-1 gap-2 rounded-lg border border-[#E5E2DC] bg-white p-2.5 sm:grid-cols-12 items-end">
            <div className="sm:col-span-5">
              <Select
                id={`pi-v-${idx}`}
                label="Product Variant"
                value={l.variant_id}
                onChange={(e) => {
                  const chosen = variants.find((v) => v.id === e.target.value);
                  setLine(idx, 'variant_id', e.target.value);
                  if (chosen?.purchase_price != null) setLine(idx, 'unit_cost', String(chosen.purchase_price));
                }}
                options={varOpts}
              />
            </div>
            <div className="sm:col-span-2"><Input id={`pi-q-${idx}`} label="Qty" type="number" min="0.001" step="0.001" required value={l.quantity} onChange={(e) => setLine(idx, 'quantity', e.target.value)} /></div>
            <div className="sm:col-span-2"><Input id={`pi-c-${idx}`} label="Unit Cost" type="number" min="0" step="0.01" required value={l.unit_cost} onChange={(e) => setLine(idx, 'unit_cost', e.target.value)} /></div>
            <div className="sm:col-span-2"><Input id={`pi-d-${idx}`} label="Line Disc" type="number" min="0" step="0.01" value={l.discount_amount} onChange={(e) => setLine(idx, 'discount_amount', e.target.value)} /></div>
            <div className="sm:col-span-1 flex items-center gap-1">
              <Input id={`pi-g-${idx}`} label="GST%" type="number" min="0" max="100" value={l.gst_rate} onChange={(e) => setLine(idx, 'gst_rate', e.target.value)} />
              {lines.length > 1 ? <button type="button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="mt-5 rounded p-1.5 text-[#B91C1C] cursor-pointer"><Trash2 className="h-4 w-4" /></button> : null}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Input id="pur-disc" label="Header Discount (₹)" type="number" min="0" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
        <Input id="pur-fr" label="Freight Charges (₹)" type="number" min="0" step="0.01" value={freightCharges} onChange={(e) => setFreightCharges(e.target.value)} />
        <Input id="pur-oth" label="Other Charges (₹)" type="number" min="0" step="0.01" value={otherCharges} onChange={(e) => setOtherCharges(e.target.value)} />
        {mode === 'receive_now' && canPay ? (
          <Input id="pur-paid" label="Initial Paid (₹)" type="number" min="0" step="0.01" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
        ) : (
          <Input id="pur-date" label="Invoice Date" type="date" value={supInvDate} onChange={(e) => setSupInvDate(e.target.value)} />
        )}
      </div>

      <Textarea id="pur-notes" label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery instructions..." />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-4 py-3 text-xs font-mono-num">
        <span>Subtotal: {formatINR(totals.sub)} • Disc: {formatINR(totals.disc)} • GST: {formatINR(totals.tax)} • Charges: {formatINR(totals.charges)}</span>
        <span className="text-base font-bold text-[#0F6B4E]">Est. Grand Total: {formatINR(totals.grand)}</span>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" loading={saving}>{mode === 'receive_now' ? 'Save & Receive Stock' : mode === 'draft' ? 'Save Draft PO' : 'Create Purchase Order'}</Button>
      </div>
    </>
  );
}

