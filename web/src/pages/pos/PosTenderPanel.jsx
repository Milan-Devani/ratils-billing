import React from 'react';
import { ShieldAlert, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { formatINR } from '../../lib/format';

export function PosTenderPanel({
  preview,
  invDiscType,
  setInvDiscType,
  invDiscInput,
  setInvDiscInput,
  payMode,
  setPayMode,
  cashReceived,
  setCashReceived,
  payReference,
  setPayReference,
  partialPaid,
  setPartialPaid,
  splitRows,
  setSplitRows,
  notes,
  setNotes,
  approvalInfo,
  submitting,
  onCheckout,
}) {
  const grandTotal = Number(preview?.grandTotal || 0);
  const cashNum = cashReceived === '' ? grandTotal : Number(cashReceived || 0);
  const changePreview = payMode === 'cash' && cashNum > grandTotal ? cashNum - grandTotal : 0;
  const splitSum = splitRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
  const balancePreview =
    payMode === 'credit'
      ? Math.max(0, grandTotal - Number(partialPaid || 0))
      : payMode === 'split'
        ? Math.max(0, grandTotal - splitSum)
        : 0;

  return (
    <div className="space-y-3 border-t border-[#E5E2DC] bg-[#F8F7F4] p-3.5">
      <div className="grid grid-cols-12 gap-2 items-end">
        <div className="col-span-5">
          <Select id="pos-inv-disc-type" label="Bill Discount" value={invDiscType} onChange={(e) => setInvDiscType(e.target.value)}>
            <option value="fixed">Fixed (₹)</option>
            <option value="percent">Percent (%)</option>
          </Select>
        </div>
        <div className="col-span-7">
          <Input id="pos-inv-disc-val" type="number" min="0" step="0.01" label="Discount Value" value={invDiscInput} onChange={(e) => setInvDiscInput(e.target.value)} placeholder="0" />
        </div>
      </div>

      {preview ? (
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3 text-xs space-y-1">
          <div className="flex justify-between text-[#525866]"><span>Taxable Value</span><span className="font-mono-num">{formatINR(preview.taxableTotal)}</span></div>
          {Number(preview.totalDiscount) > 0 ? (
            <div className="flex justify-between text-[#0F6B4E]"><span>Total Discount ({preview.effectiveDiscountPct}%)</span><span className="font-mono-num">-{formatINR(preview.totalDiscount)}</span></div>
          ) : null}
          {preview.interState ? (
            <div className="flex justify-between text-[#525866]"><span>IGST (Inter-State)</span><span className="font-mono-num">{formatINR(preview.igstTotal)}</span></div>
          ) : (
            <div className="flex justify-between text-[#525866]"><span>CGST + SGST</span><span className="font-mono-num">{formatINR(preview.cgstTotal)} + {formatINR(preview.sgstTotal)}</span></div>
          )}
          {Number(preview.roundOff) !== 0 ? (
            <div className="flex justify-between text-[#525866]"><span>Round Off</span><span className="font-mono-num">{formatINR(preview.roundOff)}</span></div>
          ) : null}
          <div className="flex items-center justify-between border-t border-[#E5E2DC] pt-1.5 text-base font-bold text-[#14181F]">
            <span>Grand Total</span>
            <span data-testid="pos-grand-total" className="font-mono-num text-lg text-[#0F6B4E]">{formatINR(grandTotal)}</span>
          </div>
        </div>
      ) : null}

      {preview?.requires_approval && !approvalInfo ? (
        <div className="flex items-start gap-2 rounded-lg border border-[#B7791F]/40 bg-[#FFFBEB] p-2.5 text-xs text-[#92400E]">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{preview.approval_reason || 'Manager PIN approval required on checkout.'}</span>
        </div>
      ) : approvalInfo ? (
        <div className="flex items-center justify-between rounded-lg border border-[#0F6B4E]/30 bg-[#EAF5F0] px-3 py-2 text-xs text-[#0F6B4E]">
          <span>Approved by <b>{approvalInfo.approvedBy?.full_name}</b></span>
          <Badge variant="success">PIN Verified</Badge>
        </div>
      ) : null}

      <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Payment mode">
        {[
          ['cash', 'Cash'],
          ['upi', 'UPI'],
          ['card', 'Card'],
          ['split', 'Split'],
          ['credit', 'Credit'],
        ].map(([mode, lbl]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setPayMode(mode)}
            className={`min-h-10 rounded-lg text-xs font-semibold cursor-pointer border ${payMode === mode ? 'bg-[#0F6B4E] text-white border-[#0F6B4E]' : 'bg-white text-[#14181F] border-[#E5E2DC] hover:bg-[#F2EFE9]'}`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {payMode === 'cash' ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 items-end">
            <Input id="pos-cash-tendered" type="number" step="0.01" min="0" label="Cash Received (₹)" placeholder={String(grandTotal)} value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} />
            <div className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-right">
              <div className="text-[11px] text-[#525866]">Change Due</div>
              <div data-testid="pos-change-due" className="font-mono-num text-sm font-bold text-[#B7791F]">{formatINR(changePreview)}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[grandTotal, Math.ceil(grandTotal / 100) * 100, Math.ceil(grandTotal / 500) * 500, 2000]
              .filter((v, i, arr) => v > 0 && arr.indexOf(v) === i)
              .map((amt) => (
                <button key={amt} type="button" onClick={() => setCashReceived(String(amt))} className="rounded-md border border-[#E5E2DC] bg-white px-2.5 py-1 font-mono-num text-xs hover:bg-[#F2EFE9] cursor-pointer">
                  ₹{amt}
                </button>
              ))}
          </div>
        </div>
      ) : null}

      {payMode === 'upi' || payMode === 'card' ? (
        <Input
          id="pos-pay-reference"
          label={payMode === 'upi' ? 'UPI Reference / UTR (Optional)' : 'Card Terminal Auth / Last-4 Only (No Card Numbers)'}
          placeholder={payMode === 'upi' ? 'e.g. UTR339201' : 'e.g. AUTH-9021 / XX42'}
          value={payReference}
          onChange={(e) => setPayReference(e.target.value)}
        />
      ) : null}

      {payMode === 'credit' ? (
        <div className="grid grid-cols-2 gap-2 items-end">
          <Input id="pos-partial-paid" type="number" min="0" max={grandTotal} step="0.01" label="Paid Now (₹)" value={partialPaid} onChange={(e) => setPartialPaid(e.target.value)} placeholder="0" />
          <div className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-right">
            <div className="text-[11px] text-[#525866]">Khata Balance Due</div>
            <div data-testid="pos-balance-due" className="font-mono-num text-sm font-bold text-[#DC2626]">{formatINR(balancePreview)}</div>
          </div>
        </div>
      ) : null}

      {payMode === 'split' ? (
        <div className="space-y-2 rounded-lg border border-[#E5E2DC] bg-white p-2.5">
          {splitRows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-4">
                <Select id={`split-method-${idx}`} value={row.payment_method} onChange={(e) => { const n = [...splitRows]; n[idx] = { ...row, payment_method: e.target.value }; setSplitRows(n); }}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                </Select>
              </div>
              <div className="col-span-4">
                <Input id={`split-amt-${idx}`} type="number" step="0.01" min="0" placeholder="Amount" value={row.amount} onChange={(e) => { const n = [...splitRows]; n[idx] = { ...row, amount: e.target.value }; setSplitRows(n); }} />
              </div>
              <div className="col-span-3">
                <Input id={`split-ref-${idx}`} placeholder="Ref" value={row.reference} onChange={(e) => { const n = [...splitRows]; n[idx] = { ...row, reference: e.target.value }; setSplitRows(n); }} />
              </div>
              <div className="col-span-1 text-right">
                {splitRows.length > 1 ? (
                  <button type="button" onClick={() => setSplitRows(splitRows.filter((_, i) => i !== idx))} className="text-[#DC2626] cursor-pointer"><Trash2 className="h-4 w-4" /></button>
                ) : null}
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between pt-1 text-xs">
            <button type="button" onClick={() => setSplitRows([...splitRows, { payment_method: 'upi', amount: Math.max(0, grandTotal - splitSum).toFixed(2), reference: '' }])} className="inline-flex items-center gap-1 font-semibold text-[#0F6B4E] cursor-pointer">
              <Plus className="h-3.5 w-3.5" /> Add Tender Line
            </button>
            <span className="font-mono-num text-[#525866]">Remaining: <b>{formatINR(balancePreview)}</b></span>
          </div>
        </div>
      ) : null}

      <Input id="pos-bill-notes" placeholder="Optional bill note..." value={notes} onChange={(e) => setNotes(e.target.value)} />

      <Button id="pos-complete-sale-btn" size="lg" className="w-full" loading={submitting} disabled={!preview || grandTotal < 0} leftIcon={CheckCircle2} onClick={onCheckout}>
        Complete Sale • {formatINR(grandTotal)}
      </Button>
    </div>
  );
}
