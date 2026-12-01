import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Plus, Edit3, Trash2, CheckCircle2, XCircle, Tags } from 'lucide-react';
import { Card, CardBody, Badge } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { DataTable } from '../../components/ui/DataTable';
import { apiClient } from '../../lib/api';
import { hasUserPermission } from '../../config/navigation';
import { pushToast } from '../../store/uiSlice';
import { cn } from '../../lib/format';
import { CategoryFormModal, CategoryDeleteModal, AttributeFormModal } from './CategoryModals';

export function CategoriesPage() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const canWrite = hasUserPermission(user, 'categories', 'write');
  const canDelete = hasUserPermission(user, 'categories', 'delete');

  const [tab, setTab] = useState('categories');
  const [categories, setCategories] = useState([]);
  const [allCategories, setAllCategories] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState('name_asc');
  const [attributes, setAttributes] = useState([]);
  const [verticalFilter, setVerticalFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [deleteCat, setDeleteCat] = useState(null);
  const [attrOpen, setAttrOpen] = useState(false);
  const [editingAttr, setEditingAttr] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [pagedRes, allRes, attrRes] = await Promise.all([
        apiClient.get('/categories', { params: { paginate: true, page, limit: 10, search: search || undefined, status: statusFilter, sort } }),
        apiClient.get('/categories', { params: { include_inactive: true } }),
        apiClient.get('/attributes', { params: { vertical: verticalFilter || undefined, include_inactive: true } }),
      ]);
      setCategories(pagedRes.data?.data || []);
      setMeta(pagedRes.data?.meta || { page: 1, totalPages: 1, total: 0 });
      setAllCategories(allRes.data?.data || []);
      setAttributes(attrRes.data?.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load categories.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, sort, verticalFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleCategoryStatus = async (cat) => {
    try {
      await apiClient.patch(`/categories/${cat.id}/status`, { is_active: !cat.is_active });
      dispatch(pushToast({ type: 'success', title: 'Status Updated', message: `"${cat.name}" marked ${!cat.is_active ? 'active' : 'inactive'}.` }));
      loadData();
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Update Failed', message: err.message }));
    }
  };

  return renderCategoriesWorkspace({
    tab, setTab, categories, allCategories, meta, page, setPage, search, setSearch,
    statusFilter, setStatusFilter, sort, setSort, attributes, verticalFilter, setVerticalFilter,
    loading, error, loadData, canWrite, canDelete, formOpen, setFormOpen, editingCat, setEditingCat,
    deleteCat, setDeleteCat, attrOpen, setAttrOpen, editingAttr, setEditingAttr, toggleCategoryStatus, dispatch,
  });
}

function renderCategoriesWorkspace(ctx) {
  const {
    tab, setTab, categories, meta, setPage, search, setSearch,
    statusFilter, setStatusFilter, sort, setSort, loading, error, loadData,
    canWrite, canDelete, setFormOpen, setEditingCat, setDeleteCat, setAttrOpen, setEditingAttr, toggleCategoryStatus,
  } = ctx;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#14181F]">Categories & Variant Attributes</h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#525866]">
            Organize departments, default GST slabs, and variant dimensions (Size, Color, Weight, Capacity).
          </p>
        </div>
        {canWrite ? (
          tab === 'categories' ? (
            <Button leftIcon={Plus} onClick={() => { setEditingCat(null); setFormOpen(true); }}>Add Category</Button>
          ) : (
            <Button leftIcon={Plus} onClick={() => { setEditingAttr(null); setAttrOpen(true); }}>Add Attribute</Button>
          )
        ) : null}
      </div>

      <div className="flex gap-2 border-b border-[#E5E2DC] pb-2" role="tablist">
        {[['categories', 'Categories'], ['attributes', 'Variant Attributes']].map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors cursor-pointer',
              tab === k ? 'bg-[#0F6B4E] text-white' : 'bg-white border border-[#E5E2DC] text-[#525866] hover:bg-[#F2EFE9]'
            )}
          >
            {lbl}
          </button>
        ))}
      </div>

      {tab === 'categories' ? (
        <Card>
          <CardBody>
            <DataTable
              searchValue={search}
              onSearchChange={(v) => { setSearch(v); setPage(1); }}
              searchPlaceholder="Search category name or description..."
              filterSlot={
                <div className="flex w-full sm:w-auto flex-col sm:flex-row gap-2">
                  <div className="w-full sm:w-40">
                    <Select aria-label="Category status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} options={[{ value: 'all', label: 'All Statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
                  </div>
                  <div className="w-full sm:w-44">
                    <Select aria-label="Sort categories" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'name_asc', label: 'Name (A–Z)' }, { value: 'name_desc', label: 'Name (Z–A)' }, { value: 'products_desc', label: 'Most Products' }, { value: 'newest', label: 'Newest First' }]} />
                  </div>
                </div>
              }
              columns={buildCategoryColumns({ canWrite, canDelete, setEditingCat, setFormOpen, toggleCategoryStatus, setDeleteCat })}
              rows={categories}
              loading={loading}
              error={error}
              onRetry={loadData}
              page={meta.page}
              totalPages={meta.totalPages}
              totalCount={meta.total}
              onPageChange={setPage}
              emptyTitle="No categories found"
              emptyDescription="Create product categories to organize your retail stock and GST defaults."
            />
          </CardBody>
        </Card>
      ) : renderAttributesSection(ctx)}

      {renderCategoryModals(ctx)}
    </div>
  );
}


function buildCategoryColumns({ canWrite, canDelete, setEditingCat, setFormOpen, toggleCategoryStatus, setDeleteCat }) {
  return [
    {
      key: 'name',
      header: 'Category',
      render: (r) => (
        <div className="flex items-center gap-3">
          {r.image_url ? (
            <img src={r.image_url} alt={r.name} className="h-9 w-9 rounded-md object-cover border border-[#E5E2DC]" />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[#E6F4EE] text-[#0F6B4E]"><Tags className="h-4 w-4" /></div>
          )}
          <div>
            <div className="font-semibold text-[#14181F]">{r.name}</div>
            {r.description ? <div className="text-xs text-[#525866] line-clamp-1">{r.description}</div> : null}
          </div>
        </div>
      ),
    },
    { key: 'parent_name', header: 'Parent', render: (r) => r.parent_name || '—' },
    { key: 'default_gst_rate', header: 'Default GST', align: 'right', numeric: true, render: (r) => (r.default_gst_rate != null ? `${Number(r.default_gst_rate)}%` : '—') },
    { key: 'product_count', header: 'Products', align: 'right', numeric: true, render: (r) => <Badge variant="info">{r.product_count} items</Badge> },
    { key: 'is_active', header: 'Status', render: (r) => <Badge variant={r.is_active ? 'success' : 'neutral'}>{r.is_active ? 'Active' : 'Inactive'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          {canWrite ? (
            <>
              <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => { setEditingCat(r); setFormOpen(true); }}>Edit</Button>
              <Button size="sm" variant="ghost" leftIcon={r.is_active ? XCircle : CheckCircle2} onClick={() => toggleCategoryStatus(r)}>
                {r.is_active ? 'Deactivate' : 'Activate'}
              </Button>
            </>
          ) : null}
          {canDelete ? (
            <Button size="sm" variant="danger" leftIcon={Trash2} onClick={() => setDeleteCat(r)}>Delete</Button>
          ) : null}
        </div>
      ),
    },
  ];
}

function renderAttributesSection({ attributes, verticalFilter, setVerticalFilter, loading, canWrite, setEditingAttr, setAttrOpen }) {
  return (
    <Card>
      <CardBody>
        <DataTable
          filterSlot={
            <div className="w-full sm:w-52">
              <Select aria-label="Filter vertical" value={verticalFilter} onChange={(e) => setVerticalFilter(e.target.value)} options={[{ value: '', label: 'All Retail Verticals' }, { value: 'clothing', label: 'Clothing' }, { value: 'footwear', label: 'Footwear' }, { value: 'grocery', label: 'Grocery' }, { value: 'electronics', label: 'Electronics' }, { value: 'cosmetics', label: 'Cosmetics' }, { value: 'custom', label: 'Custom' }]} />
            </div>
          }
          columns={[
            { key: 'name', header: 'Attribute', render: (r) => <span className="font-semibold">{r.name}</span> },
            { key: 'vertical', header: 'Vertical', render: (r) => <Badge variant="brand" className="uppercase">{r.vertical}</Badge> },
            { key: 'options', header: 'Values', render: (r) => <div className="flex flex-wrap gap-1">{(r.options || []).slice(0, 6).map((o) => <Badge key={o} variant="neutral">{o}</Badge>)}</div> },
            { key: 'actions', header: '', align: 'right', render: (r) => (canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} onClick={() => { setEditingAttr(r); setAttrOpen(true); }}>Edit</Button> : null) },
          ]}
          rows={attributes}
          loading={loading}
        />
      </CardBody>
    </Card>
  );
}

function renderCategoryModals({ formOpen, setFormOpen, editingCat, allCategories, attributes, deleteCat, setDeleteCat, attrOpen, setAttrOpen, editingAttr, loadData, dispatch }) {
  return (
    <>
      <CategoryFormModal open={formOpen} onClose={() => setFormOpen(false)} editingCategory={editingCat} allCategories={allCategories} attributes={attributes} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Category Saved', message: 'Department list updated.' })); loadData(); }} />
      <CategoryDeleteModal open={Boolean(deleteCat)} onClose={() => setDeleteCat(null)} category={deleteCat} allCategories={allCategories} onDeleted={() => { dispatch(pushToast({ type: 'info', title: 'Category Deleted', message: 'Category removed safely.' })); loadData(); }} />
      <AttributeFormModal open={attrOpen} onClose={() => setAttrOpen(false)} editingAttr={editingAttr} onSaved={() => { dispatch(pushToast({ type: 'success', title: 'Attribute Saved', message: 'Variant attribute updated.' })); loadData(); }} />
    </>
  );
}

