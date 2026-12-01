import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Edit3, Printer } from 'lucide-react';
import { Card, CardBody, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { Modal } from '../../components/ui/Modal';
import { apiClient } from '../../lib/api';
import { pushToast } from '../../store/uiSlice';
import { formatINR, formatNumber } from '../../lib/format';

export function VariantDirectoryTab({ categories = [], canWrite = false, canSeeCost = false, onQueueLabel }) {
  const dispatch = useDispatch();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingVar, setEditingVar] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadVariants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get('/variants', {
        params: { page, limit: 15, search: search || undefined, category_id: catFilter || undefined, stock_filter: stockFilter || undefined },
      });
      setRows(res.data?.data || []);
      setMeta(res.data?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || 'Could not load variants.');
    } finally {
      setLoading(false);
    }
  }, [page, search, catFilter, stockFilter]);

  useEffect(() => {
    loadVariants();
  }, [loadVariants]);

  const saveEdit = async (e) => {
    e.preventDefault();
    if (!editingVar) return;
    setSaving(true);
    try {
      await apiClient.put(`/variants/${editingVar.id}`, {
        variant_name: editingVar.variant_name,
        sku: editingVar.sku,
        barcode: editingVar.barcode,
        purchase_price: Number(editingVar.purchase_price || 0),
        mrp: Number(editingVar.mrp || 0),
        selling_price: Number(editingVar.selling_price || 0),
        low_stock_threshold: Number(editingVar.low_stock_threshold || 0),
        status: editingVar.status,
      });
      dispatch(pushToast({ type: 'success', title: 'Variant Updated', message: `Saved SKU ${editingVar.sku}.` }));
      setEditingVar(null);
      loadVariants();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Update Failed', message: err.message }));
    } finally {
      setSaving(false);
    }
  };

  return renderVariantDirectoryBody({
    rows, meta, page, setPage, search, setSearch, catFilter, setCatFilter,
    stockFilter, setStockFilter, loading, error, loadVariants, categories,
    canWrite, canSeeCost, onQueueLabel, editingVar, setEditingVar, saveEdit, saving,
  });
}

function renderVariantDirectoryBody({
  rows, meta, page, setPage, search, setSearch, catFilter, setCatFilter,
  stockFilter, setStockFilter, loading, error, loadVariants, categories,
  canWrite, canSeeCost, onQueueLabel, editingVar, setEditingVar, saveEdit, saving,
}) {
  return (
    <Card>
      <CardBody>
        <DataTable
          searchValue={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          searchPlaceholder="Search product, variant, SKU, or barcode..."
          filterSlot={
            <div className="flex w-full sm:w-auto flex-col sm:flex-row gap-2">
              <div className="w-full sm:w-44">
                <Select aria-label="Variant category" value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
              </div>
              <div className="w-full sm:w-40">
                <Select aria-label="Variant stock" value={stockFilter} onChange={(e) => { setStockFilter(e.target.value); setPage(1); }} options={[{ value: '', label: 'All Stock' }, { value: 'low', label: 'Low Stock' }, { value: 'out', label: 'Out of Stock' }]} />
              </div>
            </div>
          }
          columns={[
            { key: 'product_name', header: 'Product & Variant', render: (r) => <div><div className="font-semibold">{r.product_name}</div><div className="text-xs text-[#525866]">{r.variant_name}</div></div> },
            { key: 'sku', header: 'SKU / Barcode', numeric: true, render: (r) => <div><div>{r.sku}</div><div className="text-xs text-[#525866]">{r.barcode || 'No barcode'}</div></div> },
            ...(canSeeCost ? [{ key: 'purchase_price', header: 'Cost', align: 'right', numeric: true, render: (r) => formatINR(r.purchase_price) }] : []),
            { key: 'selling_price', header: 'Selling / MRP', align: 'right', numeric: true, render: (r) => <div><div>{formatINR(r.selling_price)}</div><div className="text-xs text-[#525866]">MRP {formatINR(r.mrp)}</div></div> },
            { key: 'stock_qty', header: 'Stock', align: 'right', numeric: true, render: (r) => <Badge variant={Number(r.stock_qty) <= 0 ? 'danger' : Number(r.stock_qty) <= Number(r.low_stock_threshold) ? 'warning' : 'success'}>{formatNumber(r.stock_qty)} {r.unit_code}</Badge> },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              render: (r) => (
                <div className="inline-flex gap-1.5">
                  {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => setEditingVar({ ...r })}>Edit</Button> : null}
                  <Button size="sm" variant="ghost" leftIcon={Printer} onClick={() => onQueueLabel?.(r)}>Label</Button>
                </div>
              ),
            },
          ]}
          rows={rows}
          loading={loading}
          error={error}
          onRetry={loadVariants}
          page={meta.page}
          totalPages={meta.totalPages}
          totalCount={meta.total}
          onPageChange={setPage}
        />

        {editingVar ? (
          <Modal open={Boolean(editingVar)} onClose={() => setEditingVar(null)} title={`Edit Variant — ${editingVar.sku}`} description="Stock quantity is read-only here and managed strictly through inventory transactions." size="md" preventClose={saving}>
            <form onSubmit={saveEdit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input id="ev-name" label="Variant Name" value={editingVar.variant_name} onChange={(e) => setEditingVar({ ...editingVar, variant_name: e.target.value })} required />
                <Input id="ev-sku" label="SKU" value={editingVar.sku} onChange={(e) => setEditingVar({ ...editingVar, sku: e.target.value })} required />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input id="ev-bc" label="Barcode" value={editingVar.barcode || ''} onChange={(e) => setEditingVar({ ...editingVar, barcode: e.target.value })} placeholder="Code 128 / EAN" />
                <Input id="ev-stock-ro" label="Current Stock (Read-Only)" value={`${formatNumber(editingVar.stock_qty)} (use Inventory)`} disabled />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {canSeeCost ? <Input id="ev-cost" label="Purchase Price" type="number" step="0.01" value={editingVar.purchase_price ?? 0} onChange={(e) => setEditingVar({ ...editingVar, purchase_price: e.target.value })} /> : null}
                <Input id="ev-mrp" label="MRP" type="number" step="0.01" value={editingVar.mrp ?? 0} onChange={(e) => setEditingVar({ ...editingVar, mrp: e.target.value })} />
                <Input id="ev-sell" label="Selling Price" type="number" step="0.01" value={editingVar.selling_price ?? 0} onChange={(e) => setEditingVar({ ...editingVar, selling_price: e.target.value })} required />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setEditingVar(null)}>Cancel</Button>
                <Button type="submit" loading={saving}>Save Variant</Button>
              </div>
            </form>
          </Modal>
        ) : null}
      </CardBody>
    </Card>
  );
}

