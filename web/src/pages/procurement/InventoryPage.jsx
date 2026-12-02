import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Boxes, AlertTriangle, TrendingUp, SlidersHorizontal, Truck, RefreshCw } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatNumber, formatDateIN, cn } from '../../lib/format';
import { StockAdjustmentModal } from './StockAdjustmentModal';

export function InventoryPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canAdjust = hasUserPermission(user, 'inventory', 'adjust');
  const canSeeCost = hasUserPermission(user, 'financials', 'read');
  const canCreatePurchase = hasUserPermission(user, 'purchases', 'write');

  const activeTab = searchParams.get('tab') || 'overview';
  const [summary, setSummary] = useState({});
  const [stockRows, setStockRows] = useState([]);
  const [stockMeta, setStockMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [allVariants, setAllVariants] = useState([]);
  const [movements, setMovements] = useState([]);
  const [movMeta, setMovMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [adjustments, setAdjustments] = useState([]);
  const [categories, setCategories] = useState([]);

  const [stockPage, setStockPage] = useState(1);
  const [movPage, setMovPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [movSearch, setMovSearch] = useState('');
  const [movType, setMovType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [adjOpen, setAdjOpen] = useState(false);
  const [preselectedVar, setPreselectedVar] = useState(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, stkRes, movRes, adjRes, catRes, allVarRes] = await Promise.all([
        apiClient.get('/inventory/summary'),
        apiClient.get('/inventory/stock', { params: { page: stockPage, limit: 12, search: search || undefined, category_id: catFilter || undefined, stock_filter: stockFilter || undefined } }),
        apiClient.get('/inventory/movements', { params: { page: movPage, limit: 15, search: movSearch || undefined, movement_type: movType || undefined } }),
        apiClient.get('/inventory/adjustments', { params: { limit: 25 } }),
        apiClient.get('/categories'),
        apiClient.get('/inventory/stock', { params: { limit: 150 } }),
      ]);
      setSummary(sumRes.data?.data || {});
      setStockRows(stkRes.data?.data || []);
      setStockMeta(stkRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
      setMovements(movRes.data?.data || []);
      setMovMeta(movRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
      setAdjustments(adjRes.data?.data || []);
      setCategories(catRes.data?.data || []);
      setAllVariants(allVarRes.data?.data || []);
    } catch (err) {
      setError(err.message || 'Could not load inventory data.');
    } finally {
      setLoading(false);
    }
  }, [stockPage, search, catFilter, stockFilter, movPage, movSearch, movType]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  return renderInventoryWorkspace({
    activeTab, setSearchParams, summary, stockRows, stockMeta, allVariants, movements, movMeta,
    adjustments, categories, setStockPage, setMovPage, search, setSearch, catFilter, setCatFilter,
    stockFilter, setStockFilter, movSearch, setMovSearch, movType, setMovType,
    loading, error, loadInventory, canAdjust, canSeeCost, canCreatePurchase,
    adjOpen, setAdjOpen, preselectedVar, setPreselectedVar, navigate, dispatch,
  });
}

function renderInventoryWorkspace(ctx) {
  const {
    activeTab, setSearchParams, summary, loadInventory, loading, canAdjust, canSeeCost,
    setAdjOpen, setPreselectedVar,
  } = ctx;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Inventory & Stock Ledger</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Variant-level stock overview, immutable movement history, recount/damage adjustments, and low-stock reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" leftIcon={RefreshCw} loading={loading} onClick={loadInventory}>Refresh</Button>
          {canAdjust ? (
            <Button leftIcon={SlidersHorizontal} onClick={() => { setPreselectedVar(null); setAdjOpen(true); }}>
              Stock Adjustment
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active SKUs & Units" value={`${summary.active_variants ?? 0} SKUs`} subtext={`${formatNumber(summary.total_units ?? 0)} total units`} icon={Boxes} />
        <StatCard label="Low-Stock Alerts" value={String(summary.low_stock_count ?? 0)} subtext="At or below min level" icon={AlertTriangle} accent="amber" />
        <StatCard label="Out-of-Stock SKUs" value={String(summary.out_of_stock_count ?? 0)} subtext={`${summary.expiring_soon_count ?? 0} expiring in 30d`} icon={AlertTriangle} accent="crimson" />
        <StatCard label={canSeeCost ? 'Inventory Cost Value' : 'Inventory Retail Value'} value={formatINR(canSeeCost ? summary.cost_valuation ?? 0 : summary.retail_valuation ?? 0)} subtext={canSeeCost ? `Retail: ${formatINR(summary.retail_valuation ?? 0)}` : 'Sellable valuation'} icon={TrendingUp} accent="emerald" />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DC] pb-2" role="tablist">
        {[
          ['overview', 'Inventory Overview'],
          ['movements', 'Stock Movement History'],
          ['adjustments', 'Adjustments Log'],
          ['low-stock', 'Low-Stock Report'],
        ].map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={activeTab === k}
            onClick={() => setSearchParams({ tab: k })}
            className={cn(
              'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer',
              activeTab === k ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E2DC] text-[#525866] hover:bg-[#F2EFE9]'
            )}
          >
            {lbl}
          </button>
        ))}
      </div>

      {renderInventoryActiveTab(ctx)}
    </div>
  );
}


function renderInventoryActiveTab(ctx) {
  const {
    activeTab, summary, stockRows, stockMeta, allVariants, movements, movMeta,
    adjustments, categories, setStockPage, setMovPage, search, setSearch,
    catFilter, setCatFilter, stockFilter, setStockFilter, movSearch, setMovSearch,
    movType, setMovType, loading, error, loadInventory, canAdjust, canSeeCost,
    canCreatePurchase, adjOpen, setAdjOpen, preselectedVar, setPreselectedVar, navigate, dispatch,
  } = ctx;

  if (activeTab === 'movements') {
    return (
      <>
        <Card>
          <CardBody>
            <DataTable
              searchValue={movSearch}
              onSearchChange={(v) => { setMovSearch(v); setMovPage(1); }}
              searchPlaceholder="Search product, SKU, barcode, or GRN/ADJ reference..."
              filterSlot={
                <div className="w-full sm:w-52">
                  <Select
                    aria-label="Movement type"
                    value={movType}
                    onChange={(e) => { setMovType(e.target.value); setMovPage(1); }}
                    options={[
                      { value: '', label: 'All Movement Types' },
                      { value: 'purchase', label: 'Purchase Received (+)' },
                      { value: 'sale', label: 'POS Sale (-)' },
                      { value: 'adjustment', label: 'Stock Recount / Adjust' },
                      { value: 'damage', label: 'Damaged (-)' },
                      { value: 'loss', label: 'Lost / Shrinkage (-)' },
                      { value: 'purchase_return', label: 'Purchase Return (-)' },
                      { value: 'opening', label: 'Opening Stock' },
                    ]}
                  />
                </div>
              }
              columns={[
                { key: 'created_at', header: 'Date & Time', numeric: true, render: (r) => <span className="text-xs text-[#525866]">{formatDateIN(r.created_at, true)}</span> },
                { key: 'product_name', header: 'Product & SKU', render: (r) => <div><div className="font-semibold">{r.product_name} ({r.variant_name})</div><div className="font-mono-num text-xs text-[#525866]">{r.sku}</div></div> },
                { key: 'movement_type', header: 'Type / Ref', render: (r) => <div><Badge variant={Number(r.quantity_change) >= 0 ? 'success' : 'warning'}>{r.movement_type}</Badge><div className="font-mono-num text-[11px] text-[#525866] mt-0.5">{r.reference_number || '—'}</div></div> },
                { key: 'previous_qty', header: 'Before', align: 'right', numeric: true, render: (r) => formatNumber(r.previous_qty) },
                { key: 'quantity_change', header: 'Change', align: 'right', numeric: true, render: (r) => <span className={Number(r.quantity_change) >= 0 ? 'font-semibold text-[#15803D]' : 'font-semibold text-[#B91C1C]'}>{Number(r.quantity_change) > 0 ? `+${formatNumber(r.quantity_change)}` : formatNumber(r.quantity_change)}</span> },
                { key: 'new_qty', header: 'After', align: 'right', numeric: true, render: (r) => <strong>{formatNumber(r.new_qty)}</strong> },
                { key: 'created_by_name', header: 'By', render: (r) => <span className="text-xs">{r.created_by_name}</span> },
              ]}
              rows={movements}
              loading={loading}
              error={error}
              onRetry={loadInventory}
              page={movMeta.page}
              totalPages={movMeta.totalPages}
              totalCount={movMeta.total}
              onPageChange={setMovPage}
            />
          </CardBody>
        </Card>
        <StockAdjustmentModal open={adjOpen} onClose={() => setAdjOpen(false)} variants={allVariants} preselectedVariant={preselectedVar} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Stock Adjusted', message: 'Movement recorded.' })); loadInventory(); }} />
      </>
    );
  }

  return renderInventoryRemainingTabs({
    activeTab, summary, stockRows, stockMeta, allVariants, adjustments, categories,
    setStockPage, search, setSearch, catFilter, setCatFilter, stockFilter, setStockFilter,
    loading, error, loadInventory, canAdjust, canSeeCost, canCreatePurchase,
    adjOpen, setAdjOpen, preselectedVar, setPreselectedVar, navigate, dispatch,
  });
}


function renderInventoryRemainingTabs(ctx) {
  const {
    activeTab, summary, adjustments, loading, canSeeCost, canCreatePurchase,
    adjOpen, setAdjOpen, allVariants, preselectedVar, navigate, loadInventory, dispatch,
  } = ctx;

  if (activeTab === 'adjustments') {
    return (
      <>
        <Card>
          <CardHeader title="Stock Adjustments History" subtitle="Audited physical recounts, damages, losses, and write-offs" />
          <CardBody>
            <DataTable
              columns={[
                { key: 'adjustment_number', header: 'Adj #', numeric: true },
                { key: 'adjustment_type', header: 'Type', render: (r) => <Badge variant="warning" className="uppercase">{r.adjustment_type}</Badge> },
                { key: 'reason', header: 'Reason' },
                { key: 'item_count', header: 'SKUs', align: 'right', numeric: true },
                ...(canSeeCost ? [{ key: 'total_cost_impact', header: 'Cost Impact', align: 'right', numeric: true, render: (r) => formatINR(r.total_cost_impact) }] : []),
                { key: 'created_by_name', header: 'Recorded By', render: (r) => `${r.created_by_name || 'Staff'} • ${formatDateIN(r.created_at, true)}` },
              ]}
              rows={adjustments}
              loading={loading}
              emptyTitle="No stock adjustments recorded"
              emptyDescription="Record physical recounts, damages, or shrinkage here."
            />
          </CardBody>
        </Card>
        <StockAdjustmentModal open={adjOpen} onClose={() => setAdjOpen(false)} variants={allVariants} preselectedVariant={preselectedVar} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Stock Adjusted', message: 'Movement recorded.' })); loadInventory(); }} />
      </>
    );
  }

  if (activeTab === 'low-stock') {
    return (
      <>
        <Card>
          <CardHeader
            title="Low-Stock & Reorder Alert Report"
            subtitle="Active SKUs at or below minimum stock threshold or expiring within 30 days"
            action={canCreatePurchase ? <Button size="sm" leftIcon={Truck} onClick={() => navigate('/app/purchases?action=new-po')}>Create Purchase Order</Button> : null}
          />
          <CardBody>
            <DataTable
              columns={[
                { key: 'product_name', header: 'Product & Variant', render: (r) => <div><div className="font-semibold">{r.product_name} ({r.variant_name})</div><div className="font-mono-num text-xs text-[#525866]">{r.sku}</div></div> },
                { key: 'category_name', header: 'Category', render: (r) => r.category_name || '—' },
                { key: 'stock_qty', header: 'Current Stock', align: 'right', numeric: true, render: (r) => <Badge variant={Number(r.stock_qty) <= 0 ? 'danger' : 'warning'}>{formatNumber(r.stock_qty)} {r.unit_code}</Badge> },
                { key: 'low_stock_threshold', header: 'Min Level', align: 'right', numeric: true, render: (r) => formatNumber(r.low_stock_threshold) },
                { key: 'reorder_qty', header: 'Suggested Reorder', align: 'right', numeric: true, render: (r) => <strong>{formatNumber(Math.max(1, Number(r.low_stock_threshold) * 2 - Number(r.stock_qty)))} {r.unit_code}</strong> },
              ]}
              rows={summary.alerts || []}
              rowKey="variant_id"
              loading={loading}
              emptyTitle="All stocked items are above minimum thresholds"
              emptyDescription="Items dropping to or below their minimum stock level appear here automatically."
            />
          </CardBody>
        </Card>
        <StockAdjustmentModal open={adjOpen} onClose={() => setAdjOpen(false)} variants={allVariants} preselectedVariant={preselectedVar} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Stock Adjusted', message: 'Movement recorded.' })); loadInventory(); }} />
      </>
    );
  }

  return renderInventoryOverviewGrid(ctx);
}


function renderInventoryOverviewGrid(ctx) {
  const {
    summary, stockRows, stockMeta, allVariants, categories, setStockPage, search, setSearch,
    catFilter, setCatFilter, stockFilter, setStockFilter, loading, error, loadInventory,
    canAdjust, canSeeCost, adjOpen, setAdjOpen, preselectedVar, setPreselectedVar, dispatch,
  } = ctx;

  return (
    <div className="space-y-4">
      <Card>
        <CardBody>
          <DataTable
            searchValue={search}
            onSearchChange={(v) => { setSearch(v); setStockPage(1); }}
            searchPlaceholder="Search product, variant, SKU, or barcode..."
            filterSlot={
              <div className="flex w-full sm:w-auto flex-wrap gap-2">
                <div className="w-full sm:w-44">
                  <Select aria-label="Inventory category" value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setStockPage(1); }} options={[{ value: '', label: 'All Categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
                </div>
                <div className="w-full sm:w-40">
                  <Select aria-label="Inventory stock level" value={stockFilter} onChange={(e) => { setStockFilter(e.target.value); setStockPage(1); }} options={[{ value: '', label: 'All Stock Levels' }, { value: 'low', label: 'Low Stock' }, { value: 'out', label: 'Out of Stock' }, { value: 'healthy', label: 'Healthy Stock' }]} />
                </div>
              </div>
            }
            columns={[
              { key: 'product_name', header: 'Product & Variant', render: (r) => <div><div className="font-semibold">{r.product_name}</div><div className="text-xs text-[#525866]">{r.variant_name} • {r.category_name || 'Uncategorized'}</div></div> },
              { key: 'sku', header: 'SKU / Barcode', numeric: true, render: (r) => <div><div>{r.sku}</div><div className="text-xs text-[#525866]">{r.barcode || '—'}</div></div> },
              { key: 'stock_qty', header: 'In Stock', align: 'right', numeric: true, render: (r) => <Badge variant={Number(r.stock_qty) <= 0 ? 'danger' : Number(r.stock_qty) <= Number(r.low_stock_threshold) ? 'warning' : 'success'}>{formatNumber(r.stock_qty)} {r.unit_code}</Badge> },
              ...(canSeeCost ? [{ key: 'weighted_avg_cost', header: 'Avg Cost', align: 'right', numeric: true, render: (r) => formatINR(r.weighted_avg_cost) }] : []),
              { key: 'retail_valuation', header: canSeeCost ? 'Cost / Retail Value' : 'Retail Value', align: 'right', numeric: true, render: (r) => (canSeeCost ? `${formatINR(r.cost_valuation)} / ${formatINR(r.retail_valuation)}` : formatINR(r.retail_valuation)) },
              { key: 'actions', header: '', align: 'right', render: (r) => (canAdjust ? <Button size="sm" variant="outline" onClick={() => { setPreselectedVar(r); setAdjOpen(true); }}>Adjust</Button> : null) },
            ]}
            rows={stockRows}
            rowKey="variant_id"
            loading={loading}
            error={error}
            onRetry={loadInventory}
            page={stockMeta.page}
            totalPages={stockMeta.totalPages}
            totalCount={stockMeta.total}
            onPageChange={setStockPage}
          />
        </CardBody>
      </Card>

      {(summary.category_valuation || []).length > 0 ? (
        <Card>
          <CardHeader title="Inventory Valuation by Category" subtitle="Category-wise SKU count and valuation report" />
          <CardBody>
            <DataTable
              columns={[
                { key: 'category_name', header: 'Category' },
                { key: 'sku_count', header: 'SKUs', align: 'right', numeric: true },
                { key: 'total_units', header: 'Units', align: 'right', numeric: true, render: (r) => formatNumber(r.total_units) },
                ...(canSeeCost ? [{ key: 'cost_valuation', header: 'Cost Valuation', align: 'right', numeric: true, render: (r) => formatINR(r.cost_valuation) }] : []),
                { key: 'retail_valuation', header: 'Retail Valuation', align: 'right', numeric: true, render: (r) => formatINR(r.retail_valuation) },
              ]}
              rows={summary.category_valuation}
              rowKey="category_name"
            />
          </CardBody>
        </Card>
      ) : null}

      <StockAdjustmentModal open={adjOpen} onClose={() => setAdjOpen(false)} variants={allVariants} preselectedVariant={preselectedVar} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Stock Adjusted', message: 'Movement recorded.' })); loadInventory(); }} />
    </div>
  );
}

