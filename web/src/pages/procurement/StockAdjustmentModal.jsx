import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { apiClient, createIdempotencyKey } from '../../lib/api';
import { formatNumber } from '../../lib/format';

export function StockAdjustmentModal({ open, onClose, variants = [], preselectedVariant = null, onSaved }) {
  const [adjType, setAdjType] = useState('recount');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState([{ variant_id: '', quantity: '', counted_qty: '', notes: '' }]);
  const [idemKey, setIdemKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setAdjType('recount');
    setReason('');
    setIdemKey(createIdempotencyKey('adj'));
    const firstId = preselectedVariant?.variant_id || preselectedVariant?.id || variants[0]?.variant_id || variants[0]?.id || '';
    setLines([{ variant_id: firstId, quantity: '1', counted_qty: preselectedVariant ? String(preselectedVariant.stock_qty ?? 0) : '0', notes: '' }]);
  }, [open, preselectedVariant, variants]);

  const isRecount = adjType === 'recount';
  const setLine = (idx, k, v) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, [k]: v } : l)));

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiClient.post('/inventory/adjustments', {
        adjustment_type: adjType,
        reason,
        idempotency_key: idemKey,
        items: lines.map((l) => ({
          variant_id: l.variant_id,
          ...(isRecount ? { counted_qty: Number(l.counted_qty) } : { quantity: Number(l.quantity) }),
          notes: l.notes,
        })),
      });
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Stock adjustment failed.');
    } finally {
      setSaving(false);
    }
  };

  const varOpts = variants.map((v) => ({
    value: v.variant_id || v.id,
    label: `${v.product_name} (${v.variant_name}) — ${v.sku} [Curr: ${formatNumber(v.stock_qty)}]`,
  }));

  return (
    <Modal open={open} onClose={onClose} title="Record Stock Adjustment" size="lg" preventClose={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            id="adj-type"
            label="Adjustment Type"
            value={adjType}
            onChange={(e) => setAdjType(e.target.value)}
            options={[
              { value: 'recount', label: 'Physical Recount (Set Exact Qty)' },
              { value: 'damage', label: 'Damaged Stock (-)' },
              { value: 'loss', label: 'Lost / Shrinkage (-)' },
              { value: 'expired', label: 'Expired Stock (-)' },
              { value: 'return_restock', label: 'Returned Good Stock (+)' },
              { value: 'manual_add', label: 'Manual Addition (+)' },
              { value: 'manual_deduct', label: 'Manual Deduction (-)' },
            ]}
          />
          <Input id="adj-reason" label="Adjustment Reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g., Rack recount or transit damage" />
        </div>

        <div className="space-y-2 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-[#525866]">Variants</span>
            <Button size="sm" variant="outline" leftIcon={Plus} onClick={() => setLines((p) => [...p, { variant_id: varOpts[0]?.value || '', quantity: '1', counted_qty: '0', notes: '' }])}>Add Line</Button>
          </div>
          {lines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-2 rounded-lg border border-[#E5E2DC] bg-white p-2.5 sm:grid-cols-12 items-end">
              <div className="sm:col-span-6"><Select id={`adj-v-${idx}`} label="Variant" value={line.variant_id} onChange={(e) => setLine(idx, 'variant_id', e.target.value)} options={varOpts} /></div>
              <div className="sm:col-span-3">
                {isRecount ? (
                  <Input id={`adj-c-${idx}`} label="Counted Qty" type="number" min="0" step="0.001" required value={line.counted_qty} onChange={(e) => setLine(idx, 'counted_qty', e.target.value)} />
                ) : (
                  <Input id={`adj-q-${idx}`} label="Adjust Qty" type="number" min="0.001" step="0.001" required value={line.quantity} onChange={(e) => setLine(idx, 'quantity', e.target.value)} />
                )}
              </div>
              <div className="sm:col-span-3 flex items-center gap-1">
                <Input id={`adj-n-${idx}`} label="Note" value={line.notes} onChange={(e) => setLine(idx, 'notes', e.target.value)} placeholder="Optional" />
                {lines.length > 1 ? <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="mt-5 rounded p-2 text-[#B91C1C] cursor-pointer"><Trash2 className="h-4 w-4" /></button> : null}
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>Post Adjustment</Button>
        </div>
      </form>
    </Modal>
  );
}
