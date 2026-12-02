import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Edit3, Wallet, Scale } from 'lucide-react';
import { Drawer } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Skeleton, EmptyState } from '../../components/ui/States';
import { apiRequest } from '../../lib/api';
import { formatINR, formatDateIN, formatDateTime } from '../../lib/format';
import { InvoiceDetailDrawer } from '../pos/SalesReturnAndActionModals';

export function CustomerDetailDrawer({
  customerId,
  open,
  onClose,
  canWrite,
  canAdjustBalance,
  canReadSales,
  onEdit,
  onPay,
  onAdjust,
}) {
  const [customer, setCustomer] = useState(null);
  const [tab, setTab] = useState('history');
  const [loading, setLoading] = useState(false);
  const [viewingSale, setViewingSale] = useState(null);

  const loadDetails = useCallback(async () => {
    if (!customerId || !open) return;
    setLoading(true);
    try {
      const res = await apiRequest(`/customers/${customerId}`);
      setCustomer(res.data);
    } finally {
      setLoading(false);
    }
  }, [customerId, open]);

  useEffect(() => {
    setTab('history');
    loadDetails();
  }, [loadDetails]);

  const openOriginalInvoice = async (saleId) => {
    if (!canReadSales) return;
    const res = await apiRequest(`/sales/${saleId}`);
    setViewingSale(res.data);
  };

  if (!open) return null;

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={customer ? customer.name : 'Customer Account'}
        description={customer ? `${customer.phone}${customer.company_name ? ` • ${customer.company_name}` : ''} • Member since ${formatDateIN(customer.created_at)}` : 'Loading...'}
        width="max-w-3xl"
      >
        {loading || !customer ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4] p-3 text-xs">
              <div><div className="text-[#525866]">Total Spent</div><div className="font-mono-num text-sm font-bold text-[#14181F]">{formatINR(customer.total_spent)}</div></div>
              <div><div className="text-[#525866]">Total Visits</div><div className="font-mono-num text-sm font-semibold">{customer.total_visits}</div></div>
              <div><div className="text-[#525866]">Outstanding Due</div><div className={`font-mono-num text-sm font-bold ${Number(customer.outstanding_balance) > 0 ? 'text-[#B91C1C]' : 'text-[#0F6B4E]'}`}>{formatINR(customer.outstanding_balance)}</div></div>
              <div><div className="text-[#525866]">Status</div><Badge variant={customer.status === 'active' ? 'success' : 'neutral'}>{customer.status}</Badge></div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DC] pb-2">
              <div className="flex gap-1.5">
                {[['history', `Purchase History (${customer.purchase_history?.length || 0})`], ['ledger', `Account Ledger (${customer.ledger?.length || 0})`], ['profile', 'Profile & GST']].map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setTab(k)} className={`min-h-9 rounded-lg px-3 text-xs font-semibold cursor-pointer ${tab === k ? 'bg-[#0F6B4E] text-white' : 'bg-[#F8F7F4] text-[#525866]'}`}>{lbl}</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => onEdit(customer)}>Edit</Button> : null}
                {canWrite && Number(customer.outstanding_balance) > 0 ? <Button size="sm" leftIcon={Wallet} onClick={() => onPay(customer)}>Receive Payment</Button> : null}
                {canAdjustBalance ? <Button size="sm" variant="outline" leftIcon={Scale} onClick={() => onAdjust(customer)}>Adjust Balance</Button> : null}
              </div>
            </div>

            {tab === 'history' ? (
              !(customer.purchase_history || []).length ? (
                <EmptyState title="No sales recorded yet" description="Completed POS invoices assigned to this customer will appear here." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#E5E2DC]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
                      <tr><th className="px-3 py-2">Invoice / Date</th><th className="px-3 py-2">Items Purchased</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 text-right">View</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DC]">
                      {customer.purchase_history.map((s) => (
                        <tr key={s.id} className="hover:bg-[#F8F7F4]">
                          <td className="px-3 py-2"><div className="font-mono-num font-semibold text-[#0F6B4E]">{s.invoice_number}</div><div className="text-[11px] text-[#6E7687]">{formatDateTime(s.sale_date)}</div></td>
                          <td className="px-3 py-2 max-w-xs">
                            <div className="line-clamp-2 text-[#14181F]">{s.items_summary || `${s.items_count || 0} item(s)`}</div>
                            {Number(s.returned_total) > 0 ? <div className="text-[11px] font-medium text-[#B45309]">Returned: {formatINR(s.returned_total)}</div> : null}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={s.payment_status === 'paid' ? 'success' : s.payment_status === 'partial' ? 'warning' : 'danger'}>{s.payment_status}</Badge>
                              {s.status !== 'completed' ? <Badge variant={s.status === 'cancelled' ? 'danger' : 'warning'}>{s.status}</Badge> : null}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold">{formatINR(s.grand_total)}</td>
                          <td className="px-3 py-2 text-right">{canReadSales ? <Button size="sm" variant="outline" leftIcon={Eye} onClick={() => openOriginalInvoice(s.id)}>Invoice</Button> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}

            {tab === 'ledger' ? (
              !(customer.ledger || []).length ? (
                <EmptyState title="No ledger entries" description="Credit bills, payments received, credit notes, and balance adjustments appear here." />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#E5E2DC]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F7F4] text-[#525866] border-b border-[#E5E2DC]">
                      <tr><th className="px-3 py-2">Date / Type</th><th className="px-3 py-2">Notes / Ref</th><th className="px-3 py-2 text-right">Debit (+)</th><th className="px-3 py-2 text-right">Credit (-)</th><th className="px-3 py-2 text-right">Balance</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DC]">
                      {customer.ledger.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2"><div className="font-semibold uppercase text-[#14181F]">{String(l.entry_type).replace('_', ' ')}</div><div className="text-[11px] text-[#6E7687]">{formatDateTime(l.created_at)}</div></td>
                          <td className="px-3 py-2 text-[#525866]">{l.notes || '—'}{l.reference_number ? ` (${l.reference_number})` : ''}</td>
                          <td className="px-3 py-2 text-right font-mono-num text-[#B91C1C]">{Number(l.debit_amount) > 0 ? formatINR(l.debit_amount) : '—'}</td>
                          <td className="px-3 py-2 text-right font-mono-num text-[#15803D]">{Number(l.credit_amount) > 0 ? formatINR(l.credit_amount) : '—'}</td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold">{formatINR(l.balance_after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}

            {tab === 'profile' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#E5E2DC] bg-white p-4 text-xs">
                <div><div className="text-[#6E7687]">Phone</div><div className="font-mono-num font-medium text-[#14181F]">{customer.phone}</div></div>
                <div><div className="text-[#6E7687]">Email</div><div className="font-medium text-[#14181F]">{customer.email || '—'}</div></div>
                <div><div className="text-[#6E7687]">Date of Birth</div><div className="font-medium text-[#14181F]">{customer.date_of_birth ? formatDateIN(customer.date_of_birth) : '—'}</div></div>
                <div><div className="text-[#6E7687]">Created On</div><div className="font-medium text-[#14181F]">{formatDateTime(customer.created_at)}</div></div>
                <div><div className="text-[#6E7687]">Business / Firm</div><div className="font-medium text-[#14181F]">{customer.company_name || 'Retail Consumer'}</div></div>
                <div><div className="text-[#6E7687]">GSTIN</div><div className="font-mono-num font-medium text-[#14181F]">{customer.gstin || '—'}</div></div>
                <div className="sm:col-span-2"><div className="text-[#6E7687]">Address</div><div className="font-medium text-[#14181F]">{[customer.address, customer.city, customer.state, customer.pincode].filter(Boolean).join(', ') || '—'}</div></div>
                <div className="sm:col-span-2"><div className="text-[#6E7687]">Notes</div><div className="font-medium text-[#14181F]">{customer.notes || '—'}</div></div>
              </div>
            ) : null}
          </div>
        )}
      </Drawer>

      <InvoiceDetailDrawer sale={viewingSale} onClose={() => setViewingSale(null)} canWriteSales={false} onRecordPayment={() => {}} onStartReturn={() => {}} onCancelInvoice={() => {}} />
    </>
  );
}

