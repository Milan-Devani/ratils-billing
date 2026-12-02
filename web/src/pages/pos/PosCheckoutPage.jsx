import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Search, Camera, UserPlus, Trash2, Minus, Plus,
  ShoppingBag, ReceiptIndianRupee, RotateCcw, History,
} from 'lucide-react';
import { Card, Badge } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { BarcodeScannerModal, useUsbBarcodeScanner } from '../../components/catalog/BarcodeScannerModal';
import { apiRequest } from '../../lib/api';
import { formatINR } from '../../lib/format';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { PosTenderPanel } from './PosTenderPanel';
import {
  ManagerPinModal,
  InlineCustomerModal,
  VariantPickerModal,
  InvoiceSuccessModal,
} from './PosSharedModals';
import { CustomerDetailDrawer } from '../customers/CustomerDetailDrawer';

function makeIdempotencyKey() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? `pos:${crypto.randomUUID()}`
    : `pos:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
}

export function PosCheckoutPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const canReadCustomers = hasUserPermission(user, 'customers', 'read');
  const canWriteCustomers = hasUserPermission(user, 'customers', 'write');
  const canReadSales = hasUserPermission(user, 'sales', 'read');
  const searchInputRef = useRef(null);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('');
  const [mobilePane, setMobilePane] = useState('catalog');

  const [cart, setCart] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [invDiscType, setInvDiscType] = useState('fixed');
  const [invDiscInput, setInvDiscInput] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [cashReceived, setCashReceived] = useState('');
  const [payReference, setPayReference] = useState('');
  const [partialPaid, setPartialPaid] = useState('');
  const [splitRows, setSplitRows] = useState([
    { payment_method: 'cash', amount: '', reference: '' },
    { payment_method: 'upi', amount: '', reference: '' },
  ]);
  const [notes, setNotes] = useState('');
  const [checkoutKey, setCheckoutKey] = useState(() => makeIdempotencyKey());

  const [preview, setPreview] = useState(null);
  const [approvalInfo, setApprovalInfo] = useState(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [variantPickerProduct, setVariantPickerProduct] = useState(null);
  const [completedSale, setCompletedSale] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const loadCatalogAndParties = useCallback(async () => {
    try {
      const [prodRes, catRes, custRes] = await Promise.all([
        apiRequest('/products?status=active&limit=120'),
        apiRequest('/categories'),
        canReadCustomers ? apiRequest('/customers?status=active&limit=100') : Promise.resolve({ data: [] }),
      ]);
      setProducts(prodRes.data || []);
      setCategories(Array.isArray(catRes.data) ? catRes.data : catRes.data?.items || []);
      setCustomers(custRes.data || []);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'POS Load Error', message: err.message }));
    }
  }, [dispatch, canReadCustomers]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      c.id === selectedCustomerId ||
      c.name?.toLowerCase().includes(q) ||
      c.phone?.toLowerCase().includes(q) ||
      c.gstin?.toLowerCase().includes(q) ||
      c.company_name?.toLowerCase().includes(q)
    );
  }, [customers, customerSearch, selectedCustomerId]);

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  useEffect(() => {
    loadCatalogAndParties();
  }, [loadCatalogAndParties]);

  const addVariantToCart = useCallback((variant) => {
    const maxAvail = Number(variant.stock_qty ?? 0);
    const enforceStock = variant.track_inventory !== false && !variant.allow_negative_stock;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.variant_id === variant.id);
      if (idx >= 0) {
        const nextQty = Number(prev[idx].quantity) + 1;
        if (enforceStock && nextQty > maxAvail) {
          dispatch(pushToast({ type: 'warning', title: 'Stock limit reached', message: `Only ${maxAvail} available for ${variant.product_name}.` }));
          return prev;
        }
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: nextQty };
        return copy;
      }
      if (enforceStock && maxAvail < 1) {
        dispatch(pushToast({ type: 'error', title: 'Out of stock', message: `${variant.product_name} has 0 sellable stock.` }));
        return prev;
      }
      return [
        ...prev,
        {
          variant_id: variant.id,
          product_name: variant.product_name,
          variant_name: variant.variant_name || 'Default',
          sku: variant.sku || '',
          catalogue_price: Number(variant.selling_price),
          unit_price: Number(variant.selling_price),
          quantity: 1,
          discount_type: 'fixed',
          discount_input: 0,
          stock_qty: maxAvail,
          track_inventory: variant.track_inventory !== false,
          allow_negative_stock: Boolean(variant.allow_negative_stock),
        },
      ];
    });
    setApprovalInfo(null);
    setCheckoutKey(makeIdempotencyKey());
  }, [dispatch]);

  const handleBarcodeOrCodeScan = useCallback(async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    try {
      const res = await apiRequest(`/barcodes/lookup?code=${encodeURIComponent(code)}`);
      if (res.data) {
        addVariantToCart(res.data);
        setSearchQuery('');
        dispatch(pushToast({ type: 'success', title: 'Scanned', message: `Added ${res.data.product_name}` }));
      }
    } catch {
      dispatch(pushToast({ type: 'warning', title: 'Code not found', message: `No active barcode/SKU matches "${code}".` }));
    }
  }, [addVariantToCart, dispatch]);

  useUsbBarcodeScanner(handleBarcodeOrCodeScan, !scannerOpen && !pinModalOpen && !customerModalOpen && !completedSale);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F2') { e.preventDefault(); searchInputRef.current?.focus(); }
      if (e.key === 'F8' && cart.length) { e.preventDefault(); setCart([]); setPreview(null); }
      if (e.key === 'F9') { e.preventDefault(); document.getElementById('pos-cash-tendered')?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart.length]);

  useEffect(() => {
    if (!cart.length) {
      setPreview(null);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest('/sales/preview', {
          method: 'POST',
          body: {
            customer_id: selectedCustomerId || undefined,
            invoice_discount_type: invDiscType,
            invoice_discount_input: Number(invDiscInput || 0),
            approval_token: approvalInfo?.approvalToken || undefined,
            items: cart.map((c) => ({
              variant_id: c.variant_id,
              quantity: Number(c.quantity),
              unit_price: Number(c.unit_price),
              discount_type: c.discount_type,
              discount_input: Number(c.discount_input || 0),
            })),
          },
        });
        setPreview(res.data);
      } catch (err) {
        dispatch(pushToast({ type: 'error', title: 'Bill preview error', message: err.message }));
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [cart, selectedCustomerId, invDiscType, invDiscInput, approvalInfo, dispatch]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCat && p.category_id !== selectedCat) return false;
      if (!q) return true;
      if (p.name?.toLowerCase().includes(q) || p.brand?.toLowerCase().includes(q)) return true;
      return (p.variants || []).some((v) => v.sku?.toLowerCase().includes(q) || v.barcode?.toLowerCase().includes(q));
    });
  }, [products, selectedCat, searchQuery]);

  const handleProductClick = (product) => {
    const activeVars = (product.variants || []).filter((v) => v.status === 'active');
    if (!activeVars.length) return;
    if (activeVars.length === 1) {
      const v = activeVars[0];
      addVariantToCart({ ...v, product_name: product.name, gst_rate: v.gst_rate_override ?? product.gst_rate, tax_inclusive: product.tax_inclusive, track_inventory: product.track_inventory, allow_negative_stock: product.allow_negative_stock });
    } else {
      setVariantPickerProduct(product);
    }
  };

  const resetCartForNextSale = () => {
    setCart([]);
    setPreview(null);
    setSelectedCustomerId('');
    setInvDiscType('fixed');
    setInvDiscInput('');
    setPayMode('cash');
    setCashReceived('');
    setPayReference('');
    setPartialPaid('');
    setSplitRows([{ payment_method: 'cash', amount: '', reference: '' }, { payment_method: 'upi', amount: '', reference: '' }]);
    setNotes('');
    setApprovalInfo(null);
    setCheckoutKey(makeIdempotencyKey());
  };

  const executeCheckout = async (overrideApprovalToken = approvalInfo?.approvalToken) => {
    if (!cart.length || !preview) return;
    if (preview.requires_approval && !overrideApprovalToken) {
      setPinModalOpen(true);
      return;
    }
    const grand = Number(preview.grandTotal || 0);
    let paymentBody = {};
    if (payMode === 'cash') {
      const tendered = cashReceived === '' ? grand : Number(cashReceived || 0);
      paymentBody = { payment_method: 'cash', paid_amount: grand, cash_tendered: tendered };
    } else if (payMode === 'upi' || payMode === 'card') {
      paymentBody = { payment_method: payMode, paid_amount: grand, payment_reference: payReference };
    } else if (payMode === 'credit') {
      paymentBody = { payment_method: 'cash', paid_amount: Number(partialPaid || 0) };
    } else if (payMode === 'split') {
      paymentBody = { payments: splitRows.filter((r) => Number(r.amount) > 0).map((r) => ({ payment_method: r.payment_method, amount: Number(r.amount), reference: r.reference })) };
    }

    setSubmitting(true);
    try {
      const res = await apiRequest('/sales', {
        method: 'POST',
        body: {
          idempotency_key: checkoutKey,
          customer_id: selectedCustomerId || undefined,
          invoice_discount_type: invDiscType,
          invoice_discount_input: Number(invDiscInput || 0),
          approval_token: overrideApprovalToken || undefined,
          notes,
          items: cart.map((c) => ({
            variant_id: c.variant_id,
            quantity: Number(c.quantity),
            unit_price: Number(c.unit_price),
            discount_type: c.discount_type,
            discount_input: Number(c.discount_input || 0),
          })),
          ...paymentBody,
        },
      });
      setCompletedSale(res.data);
      resetCartForNextSale();
      loadCatalogAndParties();
    } catch (err) {
      if (err.code === 'MANAGER_APPROVAL_REQUIRED') setPinModalOpen(true);
      else dispatch(pushToast({ type: 'error', title: 'Checkout blocked', message: err.message }));
    } finally {
      setSubmitting(false);
    }
  };

  const totalUnitsInCart = cart.reduce((acc, c) => acc + Number(c.quantity || 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#14181F]">POS Counter Billing</h1>
          <p className="text-xs text-[#525866]">Scan barcode (F2), adjust quantities, collect Cash/UPI/Card/Split, and print GST bill.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" leftIcon={ReceiptIndianRupee} onClick={() => navigate('/app/sales')}>Sales History</Button>
          {cart.length > 0 ? (
            <Button size="sm" variant="outline" leftIcon={RotateCcw} onClick={resetCartForNextSale}>Clear Bill (F8)</Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:hidden">
        <button type="button" onClick={() => setMobilePane('catalog')} className={`min-h-11 rounded-lg text-xs font-semibold cursor-pointer border ${mobilePane === 'catalog' ? 'bg-[#0F6B4E] text-white border-[#0F6B4E]' : 'bg-white text-[#14181F] border-[#E5E2DC]'}`}>
          Browse & Scan Catalog
        </button>
        <button type="button" onClick={() => setMobilePane('bill')} className={`min-h-11 rounded-lg text-xs font-semibold cursor-pointer border ${mobilePane === 'bill' ? 'bg-[#0F6B4E] text-white border-[#0F6B4E]' : 'bg-white text-[#14181F] border-[#E5E2DC]'}`}>
          Bill & Pay ({totalUnitsInCart}) • {formatINR(preview?.grandTotal || 0)}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={`lg:col-span-7 space-y-3 ${mobilePane === 'bill' ? 'hidden lg:block' : ''}`}>
          <Card className="p-3 space-y-3">
            <div className="flex gap-2">
              <div className="flex-1">
                <Input
                  id="pos-search-scan-input"
                  ref={searchInputRef}
                  leftIcon={Search}
                  placeholder="Scan barcode / SKU (Enter) or search item name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      e.preventDefault();
                      handleBarcodeOrCodeScan(searchQuery.trim());
                    }
                  }}
                />
              </div>
              <Button variant="outline" leftIcon={Camera} onClick={() => setScannerOpen(true)} aria-label="Open camera barcode scanner">
                <span className="hidden sm:inline">Scan</span>
              </Button>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button type="button" onClick={() => setSelectedCat('')} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer ${!selectedCat ? 'bg-[#0F6B4E] text-white' : 'bg-[#F8F7F4] text-[#525866] hover:bg-[#F2EFE9]'}`}>
                All Items
              </button>
              {categories.map((c) => (
                <button key={c.id} type="button" onClick={() => setSelectedCat(c.id)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer ${selectedCat === c.id ? 'bg-[#0F6B4E] text-white' : 'bg-[#F8F7F4] text-[#525866] hover:bg-[#F2EFE9]'}`}>
                  {c.name}
                </button>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {filteredProducts.map((p) => {
              const activeVars = (p.variants || []).filter((v) => v.status === 'active');
              const firstVar = activeVars[0];
              if (!firstVar) return null;
              const totalStock = activeVars.reduce((acc, v) => acc + Number(v.stock_qty || 0), 0);
              const outOfStock = p.track_inventory && !p.allow_negative_stock && totalStock <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => handleProductClick(p)}
                  className="flex flex-col justify-between rounded-xl border border-[#E5E2DC] bg-white p-3 text-left transition hover:border-[#0F6B4E] hover:shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-h-28"
                >
                  <div>
                    <div className="line-clamp-2 text-xs font-semibold text-[#14181F]">{p.name}</div>
                    <div className="mt-1 font-mono-num text-[11px] text-[#6E7687]">
                      {activeVars.length > 1 ? `${activeVars.length} variants` : firstVar.sku}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-1 pt-2 border-t border-[#F2EFE9]">
                    <span className="font-mono-num text-sm font-bold text-[#0F6B4E]">{formatINR(firstVar.selling_price)}</span>
                    <Badge variant={outOfStock ? 'danger' : totalStock <= 5 ? 'warning' : 'neutral'}>
                      {outOfStock ? '0 Stock' : `${totalStock} ${p.unit_code || 'pcs'}`}
                    </Badge>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <Card className={`lg:col-span-5 overflow-hidden ${mobilePane === 'catalog' ? 'hidden lg:block' : ''}`}>
          <div className="border-b border-[#E5E2DC] p-3.5 space-y-2 bg-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#525866]">Customer & GST Supply</span>
              {canWriteCustomers ? (
                <button type="button" onClick={() => setCustomerModalOpen(true)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F6B4E] hover:underline cursor-pointer">
                  <UserPlus className="h-3.5 w-3.5" /> + New Customer
                </button>
              ) : null}
            </div>
            {canReadCustomers ? (
              <Input
                id="pos-customer-search"
                placeholder="Filter customer by name, phone, or GSTIN..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                leftIcon={Search}
              />
            ) : null}
            <Select id="pos-customer-select" value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)}>
              <option value="">Walk-in Customer (Cash / Retail)</option>
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone}){c.state ? ` • ${c.state}` : ''}{Number(c.outstanding_balance) > 0 ? ` • Due ${formatINR(c.outstanding_balance)}` : ''}
                </option>
              ))}
            </Select>
            {selectedCustomerObj && canReadCustomers ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] px-2.5 py-1.5 text-xs">
                <span className="text-[#525866]">
                  Visits: <b className="font-mono-num text-[#14181F]">{selectedCustomerObj.total_visits ?? 0}</b>
                  {Number(selectedCustomerObj.outstanding_balance) > 0 ? (
                    <span className="ml-2 font-semibold text-[#B91C1C]">Due: {formatINR(selectedCustomerObj.outstanding_balance)}</span>
                  ) : null}
                </span>
                {canReadSales ? (
                  <button
                    id="pos-view-customer-history"
                    type="button"
                    onClick={() => setHistoryDrawerOpen(true)}
                    className="inline-flex items-center gap-1 font-semibold text-[#0F6B4E] hover:underline cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" /> Purchase History
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#E5E2DC] bg-white">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 px-4 text-center text-xs text-[#6E7687]">
                <ShoppingBag className="h-8 w-8 mb-2 text-[#CFCAC0]" />
                <p className="font-medium text-[#14181F]">Cart is empty</p>
                <p>Scan a barcode or tap any product on the left to start billing.</p>
              </div>
            ) : (
              cart.map((item, idx) => {
                const linePreview = preview?.lines?.find((l) => l.variant_id === item.variant_id);
                return (
                  <div key={item.variant_id} className="p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#14181F]">{item.product_name}{item.variant_name && item.variant_name !== 'Default' ? ` (${item.variant_name})` : ''}</div>
                        <div className="font-mono-num text-[11px] text-[#6E7687]">{item.sku} • GST {linePreview?.gst_rate ?? 0}%</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-sm font-bold text-[#14181F]">{formatINR(linePreview?.line_total ?? item.unit_price * item.quantity)}</span>
                        <button type="button" aria-label={`Remove ${item.product_name}`} onClick={() => setCart(cart.filter((_, i) => i !== idx))} className="text-[#DC2626] hover:opacity-80 cursor-pointer">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-1.5 items-center">
                      <div className="col-span-5 flex items-center gap-1">
                        <button type="button" aria-label="Decrease quantity" onClick={() => {
                          if (item.quantity <= 1) setCart(cart.filter((_, i) => i !== idx));
                          else { const n = [...cart]; n[idx] = { ...item, quantity: item.quantity - 1 }; setCart(n); }
                        }} className="flex h-8 w-8 items-center justify-center rounded border border-[#E5E2DC] bg-[#F8F7F4] cursor-pointer"><Minus className="h-3.5 w-3.5" /></button>
                        <input type="number" min="1" value={item.quantity} aria-label="Quantity" onChange={(e) => {
                          const q = Math.max(1, Number(e.target.value || 1));
                          const n = [...cart]; n[idx] = { ...item, quantity: q }; setCart(n);
                        }} className="h-8 w-12 rounded border border-[#E5E2DC] text-center font-mono-num text-xs" />
                        <button type="button" aria-label="Increase quantity" onClick={() => addVariantToCart({ id: item.variant_id, product_name: item.product_name, stock_qty: item.stock_qty, track_inventory: item.track_inventory, allow_negative_stock: item.allow_negative_stock })} className="flex h-8 w-8 items-center justify-center rounded border border-[#E5E2DC] bg-[#F8F7F4] cursor-pointer"><Plus className="h-3.5 w-3.5" /></button>
                      </div>
                      <div className="col-span-4">
                        <input type="number" step="0.01" min="0" aria-label="Unit price" value={item.unit_price} onChange={(e) => {
                          const n = [...cart]; n[idx] = { ...item, unit_price: e.target.value }; setCart(n); setApprovalInfo(null);
                        }} className="h-8 w-full rounded border border-[#E5E2DC] px-2 font-mono-num text-xs" title="Unit selling price (₹)" />
                      </div>
                      <div className="col-span-3">
                        <input type="number" step="0.01" min="0" aria-label="Line discount" placeholder="Disc ₹" value={item.discount_input || ''} onChange={(e) => {
                          const n = [...cart]; n[idx] = { ...item, discount_input: e.target.value }; setCart(n); setApprovalInfo(null);
                        }} className="h-8 w-full rounded border border-[#E5E2DC] px-2 font-mono-num text-xs" title="Item discount (₹)" />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {cart.length > 0 ? (
            <PosTenderPanel
              preview={preview}
              invDiscType={invDiscType}
              setInvDiscType={(v) => { setInvDiscType(v); setApprovalInfo(null); }}
              invDiscInput={invDiscInput}
              setInvDiscInput={(v) => { setInvDiscInput(v); setApprovalInfo(null); }}
              payMode={payMode}
              setPayMode={setPayMode}
              cashReceived={cashReceived}
              setCashReceived={setCashReceived}
              payReference={payReference}
              setPayReference={setPayReference}
              partialPaid={partialPaid}
              setPartialPaid={setPartialPaid}
              splitRows={splitRows}
              setSplitRows={setSplitRows}
              notes={notes}
              setNotes={setNotes}
              approvalInfo={approvalInfo}
              submitting={submitting}
              onCheckout={() => executeCheckout()}
            />
          ) : null}
        </Card>
      </div>

      <BarcodeScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleBarcodeOrCodeScan} />
      <VariantPickerModal product={variantPickerProduct} onClose={() => setVariantPickerProduct(null)} onSelectVariant={addVariantToCart} />
      <InlineCustomerModal open={customerModalOpen} onClose={() => setCustomerModalOpen(false)} onCreated={(cust) => { setCustomers((prev) => [cust, ...prev]); setSelectedCustomerId(cust.id); dispatch(pushToast({ type: 'success', title: 'Customer added', message: `${cust.name} selected for this bill.` })); }} />
      <ManagerPinModal open={pinModalOpen} onClose={() => setPinModalOpen(false)} action={preview?.required_approval_action || 'discount_override'} reasonLabel={preview?.approval_reason || 'Manager PIN required'} onApproved={(ap) => { setApprovalInfo(ap); executeCheckout(ap.approvalToken); }} />
      <InvoiceSuccessModal sale={completedSale} onClose={() => setCompletedSale(null)} />
      <CustomerDetailDrawer
        customerId={selectedCustomerId}
        open={historyDrawerOpen && Boolean(selectedCustomerId)}
        onClose={() => setHistoryDrawerOpen(false)}
        canWrite={false}
        canAdjustBalance={false}
        canReadSales={canReadSales}
        onEdit={() => {}}
        onPay={() => {}}
        onAdjust={() => {}}
      />
    </div>
  );
}




