import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Package,
  Boxes,
  AlertTriangle,
  ScanBarcode,
  Plus,
  FileSpreadsheet,
  Eye,
  Edit3,
  Printer,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { Card, CardBody, Badge, StatCard } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { BarcodeScannerModal } from '../../components/catalog/BarcodeScannerModal';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatNumber, cn } from '../../lib/format';
import { ProductFormModal } from './ProductFormModal';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import { ProductCsvModal } from './ProductCsvModal';
import { VariantDirectoryTab } from './VariantDirectoryTab';
import { BarcodeStudioTab } from './BarcodeStudioTab';

export function ProductsPage({ defaultTab = '' }) {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'products', 'write');
  const canSeeCost = hasUserPermission(user, 'financials', 'read');

  const activeTab = searchParams.get('tab') || defaultTab || 'products';
  const [summary, setSummary] = useState(null);
  const [products, setProducts] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [attributes, setAttributes] = useState([]);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState('updated');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingProd, setEditingProd] = useState(null);
  const [detailId, setDetailId] = useState('');
  const [csvOpen, setCsvOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [labelQueue, setLabelQueue] = useState([]);

  const loadLookups = useCallback(async () => {
    try {
      const [catRes, lookRes, attrRes] = await Promise.all([
        apiClient.get('/categories', { params: { include_inactive: true } }),
        apiClient.get('/settings/lookups'),
        apiClient.get('/attributes'),
      ]);
      setCategories(catRes.data?.data || []);
      setUnits(lookRes.data?.data?.units || []);
      setAttributes(attrRes.data?.data || []);
    } catch {
      // handled in main load
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, prodRes] = await Promise.all([
        apiClient.get('/products/summary'),
        apiClient.get('/products', {
          params: {
            page,
            limit: 10,
            search: search || undefined,
            category_id: catFilter || undefined,
            product_type: typeFilter || undefined,
            stock_filter: stockFilter || undefined,
            status: statusFilter,
            sort,
          },
        }),
      ]);
      setSummary(sumRes.data?.data || {});
      setProducts(prodRes.data?.data || []);
      setMeta(prodRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load products.');
    } finally {
      setLoading(false);
    }
  }, [page, search, catFilter, typeFilter, stockFilter, statusFilter, sort]);

  useEffect(() => {
    loadLookups();
  }, [loadLookups]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (searchParams.get('action') === 'new-product' && canWrite) {
      setEditingProd(null);
      setFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canWrite, setSearchParams]);

  return renderProductsWorkspace({
    activeTab, setSearchParams, summary, products, meta, categories, units, attributes,
    page, setPage, search, setSearch, catFilter, setCatFilter, typeFilter, setTypeFilter,
    stockFilter, setStockFilter, statusFilter, setStatusFilter, sort, setSort,
    loading, error, loadProducts, canWrite, canSeeCost,
    formOpen, setFormOpen, editingProd, setEditingProd, detailId, setDetailId,
    csvOpen, setCsvOpen, scannerOpen, setScannerOpen, labelQueue, setLabelQueue, dispatch,
  });
}

function renderProductsWorkspace(ctx) {
  const {
    activeTab, setSearchParams, summary, products, meta, categories, units, attributes,
    setPage, search, setSearch, catFilter, setCatFilter, typeFilter, setTypeFilter,
    stockFilter, setStockFilter, statusFilter, setStatusFilter, sort, setSort,
    loading, error, loadProducts, canWrite, canSeeCost,
    formOpen, setFormOpen, editingProd, setEditingProd, detailId, setDetailId,
    csvOpen, setCsvOpen, scannerOpen, setScannerOpen, labelQueue, setLabelQueue, dispatch,
  } = ctx;

  const s = summary || {};
  const toggleProdStatus = async (prod) => {
    const next = prod.status === 'active' ? 'inactive' : 'active';
    try {
      await apiClient.patch(`/products/${prod.id}/status`, { status: next });
      dispatch(pushToast({ type: 'success', title: 'Product Updated', message: `"${prod.name}" marked ${next}.` }));
      loadProducts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Action Failed', message: err.message }));
    }
  };

  const queueProductLabels = (prod) => {
    const items = (prod.variants || []).map((v) => ({
      variant_id: v.id,
      product_name: prod.name,
      variant_name: v.variant_name,
      sku: v.sku,
      barcode: v.barcode || v.sku,
      selling_price: v.selling_price,
      mrp: v.mrp,
      copies: 2,
    }));
    setLabelQueue(items);
    setSearchParams({ tab: 'barcodes' });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Products, Variants & Barcodes</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Catalogue dashboard, simple & multi-variant SKUs, Code 128 barcode labels, and CSV import/export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" leftIcon={ScanBarcode} onClick={() => setScannerOpen(true)}>Scan Lookup</Button>
          <Button variant="outline" leftIcon={FileSpreadsheet} onClick={() => setCsvOpen(true)}>CSV Import / Export</Button>
          {canWrite ? (
            <Button leftIcon={Plus} onClick={() => { setEditingProd(null); setFormOpen(true); }}>Add Product</Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Products" value={String(s.active_products ?? 0)} subtext={`${s.variant_products ?? 0} multi-variant • ${s.inactive_products ?? 0} inactive`} icon={Package} />
        <StatCard label="SKUs & Total Units" value={`${s.total_variants ?? 0} SKUs`} subtext={`${formatNumber(s.total_stock_units ?? 0)} units in stock`} icon={Boxes} accent="blue" />
        <StatCard label="Stock & Barcode Alerts" value={`${(s.low_stock_variants ?? 0) + (s.out_of_stock_variants ?? 0)} Alerts`} subtext={`${s.low_stock_variants ?? 0} low • ${s.out_of_stock_variants ?? 0} out • ${s.missing_barcode_count ?? 0} no barcode`} icon={AlertTriangle} accent="amber" />
        <StatCard label={canSeeCost ? 'Stock Valuation (Cost)' : 'Stock Retail Value'} value={formatINR(canSeeCost ? s.cost_valuation ?? 0 : s.retail_valuation ?? 0)} subtext={canSeeCost ? `Retail: ${formatINR(s.retail_valuation ?? 0)}` : 'Active sellable stock'} icon={ScanBarcode} accent="emerald" />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DC] pb-2" role="tablist">
        {[
          ['products', 'Product Listing'],
          ['variants', 'Variant Management'],
          ['barcodes', 'Barcodes & Label Printing'],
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

      {renderProductsActiveTab({ ...ctx, toggleProdStatus, queueProductLabels })}
    </div>
  );
}


function buildProductColumns({ canWrite, setDetailId, setEditingProd, setFormOpen, toggleProdStatus, queueProductLabels }) {
  return [
    {
      key: 'name',
      header: 'Product',
      render: (r) => (
        <div className="flex items-center gap-3">
          {r.image_url ? (
            <img src={r.image_url} alt={r.name} className="h-10 w-10 rounded-md object-cover border border-[#E5E2DC]" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#E6F4EE] text-[#0F6B4E]"><Package className="h-4 w-4" /></div>
          )}
          <div>
            <div className="font-semibold text-[#14181F]">{r.name}</div>
            <div className="text-xs text-[#525866]">{r.category_name || 'Uncategorized'}{r.brand ? ` • ${r.brand}` : ''}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'sku',
      header: 'SKU / Variants',
      numeric: true,
      render: (r) => {
        const vs = r.variants || [];
        return r.has_variants ? <Badge variant="brand">{vs.length} variants</Badge> : <span className="text-xs">{vs[0]?.sku || '—'}</span>;
      },
    },
    {
      key: 'price',
      header: 'Selling Price',
      align: 'right',
      numeric: true,
      render: (r) => {
        const prices = (r.variants || []).map((v) => Number(v.selling_price || 0));
        const minP = prices.length ? Math.min(...prices) : 0;
        const maxP = prices.length ? Math.max(...prices) : 0;
        return minP === maxP ? formatINR(minP) : `${formatINR(minP)} – ${formatINR(maxP)}`;
      },
    },
    {
      key: 'stock',
      header: 'Stock',
      align: 'right',
      numeric: true,
      render: (r) => {
        const vs = r.variants || [];
        const total = vs.reduce((s, v) => s + Number(v.stock_qty || 0), 0);
        const anyLow = vs.some((v) => Number(v.stock_qty) <= Number(v.low_stock_threshold));
        return <Badge variant={total <= 0 ? 'danger' : anyLow ? 'warning' : 'success'}>{formatNumber(total)} {r.unit_code}</Badge>;
      },
    },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={r.status === 'active' ? 'success' : 'neutral'}>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          <Button size="sm" variant="ghost" leftIcon={Eye} onClick={() => setDetailId(r.id)}>View</Button>
          {canWrite ? (
            <>
              <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => { setEditingProd(r); setFormOpen(true); }}>Edit</Button>
              <Button size="sm" variant="ghost" leftIcon={r.status === 'active' ? XCircle : CheckCircle2} onClick={() => toggleProdStatus(r)}>
                {r.status === 'active' ? 'Deactivate' : 'Activate'}
              </Button>
            </>
          ) : null}
          <Button size="sm" variant="outline" leftIcon={Printer} onClick={() => queueProductLabels(r)}>Labels</Button>
        </div>
      ),
    },
  ];
}


function renderProductsActiveTab(ctx) {
  const {
    activeTab, setSearchParams, products, meta, categories, units, attributes,
    setPage, search, setSearch, catFilter, setCatFilter, typeFilter, setTypeFilter,
    stockFilter, setStockFilter, statusFilter, setStatusFilter, sort, setSort,
    loading, error, loadProducts, canWrite, canSeeCost,
    formOpen, setFormOpen, editingProd, setEditingProd, detailId, setDetailId,
    csvOpen, setCsvOpen, scannerOpen, setScannerOpen, labelQueue, setLabelQueue,
    toggleProdStatus, queueProductLabels, dispatch,
  } = ctx;

  const handleScanLookup = async (code) => {
    try {
      const res = await apiClient.get('/barcodes/lookup', { params: { code } });
      const found = res.data?.data;
      if (found?.product_id) setDetailId(found.product_id);
    } catch (err) {
      dispatch(pushToast({ type: 'warning', title: 'Item Not Found', message: err.message }));
    }
  };

  return (
    <>
      {activeTab === 'products' ? (
        <Card>
          <CardBody>
            <DataTable
              searchValue={search}
              onSearchChange={(v) => { setSearch(v); setPage(1); }}
              searchPlaceholder="Search product name, SKU, barcode, brand, or HSN..."
              filterSlot={
                <div className="flex w-full sm:w-auto flex-wrap gap-2">
                  <div className="w-full sm:w-40">
                    <Select aria-label="Filter category" value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
                  </div>
                  <div className="w-full sm:w-36">
                    <Select aria-label="Filter type" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Types' }, { value: 'standard', label: 'Simple' }, { value: 'variant', label: 'Multi-Variant' }]} />
                  </div>
                  <div className="w-full sm:w-36">
                    <Select aria-label="Filter stock" value={stockFilter} onChange={(e) => { setStockFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Stock' }, { value: 'low', label: 'Low Stock' }, { value: 'out', label: 'Out of Stock' }]} />
                  </div>
                  <div className="w-full sm:w-36">
                    <Select aria-label="Filter status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={[{ value: 'all', label: 'All Statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
                  </div>
                  <div className="w-full sm:w-40">
                    <Select aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'updated', label: 'Recently Updated' }, { value: 'name_asc', label: 'Name (A–Z)' }, { value: 'price_asc', label: 'Price (Low–High)' }, { value: 'price_desc', label: 'Price (High–Low)' }, { value: 'stock_asc', label: 'Lowest Stock' }]} />
                  </div>
                </div>
              }
              columns={buildProductColumns({ canWrite, setDetailId, setEditingProd, setFormOpen, toggleProdStatus, queueProductLabels })}
              rows={products}
              loading={loading}
              error={error}
              onRetry={loadProducts}
              page={meta.page}
              totalPages={meta.totalPages}
              totalCount={meta.total}
              onPageChange={setPage}
              emptyTitle="No products match your filters"
              emptyDescription="Clear active filters, import a CSV file, or add a product."
              emptyActionLabel={canWrite ? 'Add Product' : ''}
              onEmptyAction={canWrite ? () => { setEditingProd(null); setFormOpen(true); } : null}
            />
          </CardBody>
        </Card>
      ) : activeTab === 'variants' ? (
        <VariantDirectoryTab
          categories={categories}
          canWrite={canWrite}
          canSeeCost={canSeeCost}
          onQueueLabel={(v) => {
            setLabelQueue([{ variant_id: v.id, product_name: v.product_name, variant_name: v.variant_name, sku: v.sku, barcode: v.barcode || v.sku, selling_price: v.selling_price, mrp: v.mrp, copies: 2 }]);
            setSearchParams({ tab: 'barcodes' });
          }}
        />
      ) : (
        <BarcodeStudioTab initialQueue={labelQueue} />
      )}

      <ProductFormModal open={formOpen} onClose={() => setFormOpen(false)} editingProduct={editingProd} categories={categories} units={units} attributes={attributes} canSeeCost={canSeeCost} onSaved={() => { dispatch(pushToast({ type: 'success', title: editingProd ? 'Product Updated' : 'Product Created', message: 'Catalog updated.' })); loadProducts(); }} />
      <ProductDetailDrawer productId={detailId} open={Boolean(detailId)} onClose={() => setDetailId('')} canWrite={canWrite} canSeeCost={canSeeCost} onEdit={(p) => { setDetailId(''); setEditingProd(p); setFormOpen(true); }} onPrintLabels={(p) => { setDetailId(''); queueProductLabels(p); }} />
      <ProductCsvModal open={csvOpen} onClose={() => setCsvOpen(false)} canWrite={canWrite} onImported={(d) => { dispatch(pushToast({ type: 'success', title: 'CSV Imported', message: `Imported ${d.importedCount} product(s) (${d.importedVariantsCount} SKUs).` })); loadProducts(); }} />
      <BarcodeScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleScanLookup} />
    </>
  );
}

