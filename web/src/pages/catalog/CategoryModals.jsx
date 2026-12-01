import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { ImageUploader } from '../../components/catalog/ImageUploader';
import { apiClient } from '../../lib/api';

export function CategoryFormModal({ open, onClose, editingCategory = null, allCategories = [], attributes = [], onSaved }) {
  const isEdit = Boolean(editingCategory);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState('');
  const [defaultGst, setDefaultGst] = useState('5');
  const [imageUrl, setImageUrl] = useState('');
  const [selectedAttrIds, setSelectedAttrIds] = useState([]);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setName(editingCategory?.name || '');
    setDescription(editingCategory?.description || '');
    setParentId(editingCategory?.parent_id || '');
    setDefaultGst(editingCategory?.default_gst_rate != null ? String(editingCategory.default_gst_rate) : '5');
    setImageUrl(editingCategory?.image_url || '');
    setSelectedAttrIds((editingCategory?.attributes || []).map((a) => a.id));
    setIsActive(editingCategory ? Boolean(editingCategory.is_active) : true);
  }, [open, editingCategory]);

  const toggleAttr = (id) => {
    setSelectedAttrIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name,
        description,
        parent_id: parentId || null,
        default_gst_rate: defaultGst === '' ? null : Number(defaultGst),
        image_url: imageUrl,
        attribute_ids: selectedAttrIds,
        is_active: isActive,
      };
      if (isEdit) await apiClient.put(`/categories/${editingCategory.id}`, payload);
      else await apiClient.post('/categories', payload);
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Failed to save category.');
    } finally {
      setSaving(false);
    }
  };

  const parentOpts = [
    { value: '', label: 'None (Top-Level Category)' },
    ...allCategories.filter((c) => c.id !== editingCategory?.id).map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit Category — ${editingCategory.name}` : 'Create Category'} size="lg" preventClose={saving}>
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input id="cat-name" label="Category Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Womens Kurtis" />
          <Select id="cat-parent" label="Parent Category" value={parentId} onChange={(e) => setParentId(e.target.value)} options={parentOpts} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            id="cat-gst"
            label="Default GST Rate"
            value={defaultGst}
            onChange={(e) => setDefaultGst(e.target.value)}
            options={[
              { value: '0', label: '0% (Exempt / Nil)' },
              { value: '3', label: '3% (Jewellery)' },
              { value: '5', label: '5% (Apparel / Essentials)' },
              { value: '12', label: '12% (Standard I)' },
              { value: '18', label: '18% (Electronics / Cosmetics)' },
              { value: '28', label: '28% (Luxury)' },
            ]}
          />
          <ImageUploader label="Category Image (Optional)" value={imageUrl} onChange={setImageUrl} disabled={saving} />
        </div>
        <Textarea id="cat-desc" label="Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short department note..." />

        <div>
          <span className="block text-sm font-medium text-[#14181F] mb-1.5">Default Variant Attributes for Category</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 max-h-36 overflow-y-auto rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-2.5">
            {attributes.map((attr) => (
              <label key={attr.id} className="flex items-center gap-2 text-xs text-[#14181F] cursor-pointer">
                <input type="checkbox" checked={selectedAttrIds.includes(attr.id)} onChange={() => toggleAttr(attr.id)} className="h-4 w-4 accent-[#0F6B4E]" />
                <span className="truncate">{attr.name} ({attr.vertical})</span>
              </label>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-[#14181F] cursor-pointer">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 accent-[#0F6B4E]" />
          <span>Active Category</span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save Category' : 'Create Category'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CategoryDeleteModal({ open, onClose, category = null, allCategories = [], onDeleted }) {
  const [reassignId, setReassignId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setReassignId('');
      setError('');
    }
  }, [open, category]);

  if (!category) return null;
  const hasProducts = Number(category.product_count) > 0;
  const otherCats = allCategories.filter((c) => c.id !== category.id && c.is_active);

  const handleDelete = async () => {
    setLoading(true);
    setError('');
    try {
      const params = reassignId ? { reassign_to_category_id: reassignId } : {};
      await apiClient.delete(`/categories/${category.id}`, { params });
      onDeleted?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Cannot delete category.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Delete Category — ${category.name}`} size="md" preventClose={loading}>
      <div className="space-y-4">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}
        {hasProducts ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FEF3C7]/60 p-3 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>{category.product_count} product(s)</strong> currently depend on "{category.name}". Direct deletion is blocked unless you reassign those products below.
              </span>
            </div>
            <Select
              id="cat-reassign"
              label="Reassign Dependent Products To"
              value={reassignId}
              onChange={(e) => setReassignId(e.target.value)}
              options={[{ value: '', label: '— Select target category —' }, ...otherCats.map((c) => ({ value: c.id, label: c.name }))]}
            />
          </div>
        ) : (
          <p className="text-sm text-[#525866]">No products depend on <strong>{category.name}</strong>. It can be safely deleted.</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button variant="danger" loading={loading} onClick={handleDelete}>
            {hasProducts && reassignId ? 'Reassign & Delete Category' : 'Delete Category'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}


export function AttributeFormModal({ open, onClose, editingAttr = null, onSaved }) {
  const isEdit = Boolean(editingAttr);
  const [name, setName] = useState('');
  const [vertical, setVertical] = useState('clothing');
  const [optionsText, setOptionsText] = useState('');
  const [isAxis, setIsAxis] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setName(editingAttr?.name || '');
    setVertical(editingAttr?.vertical || 'clothing');
    setOptionsText(Array.isArray(editingAttr?.options) ? editingAttr.options.join(', ') : '');
    setIsAxis(editingAttr ? Boolean(editingAttr.is_variant_axis) : true);
  }, [open, editingAttr]);

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const options = optionsText.split(',').map((s) => s.trim()).filter(Boolean);
      const payload = { name, vertical, input_type: options.length ? 'select' : 'text', options, is_variant_axis: isAxis };
      if (isEdit) await apiClient.put(`/attributes/${editingAttr.id}`, payload);
      else await apiClient.post('/attributes', payload);
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save attribute.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit Attribute — ${editingAttr.name}` : 'Create Variant Attribute'} size="md" preventClose={saving}>
      <form onSubmit={onSubmit} className="space-y-3.5">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3 py-2 text-xs text-[#B91C1C]">{error}</div> : null}
        <Input id="attr-name" label="Attribute Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Waist Size, Pack Weight, Model" />
        <Select
          id="attr-vert"
          label="Retail Vertical"
          value={vertical}
          onChange={(e) => setVertical(e.target.value)}
          options={[
            { value: 'clothing', label: 'Clothing & Apparel' },
            { value: 'footwear', label: 'Shoes & Footwear' },
            { value: 'grocery', label: 'Grocery & Kirana' },
            { value: 'electronics', label: 'Electronics & Mobile' },
            { value: 'cosmetics', label: 'Cosmetics & Personal Care' },
            { value: 'jewellery', label: 'Jewellery' },
            { value: 'custom', label: 'Custom / General' },
          ]}
        />
        <Input id="attr-opts" label="Allowed Values (Comma-Separated)" value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder="e.g., S, M, L, XL, XXL" hint="Leave blank for free-text attribute" />
        <label className="flex items-center gap-2 text-xs font-medium text-[#14181F] cursor-pointer">
          <input type="checkbox" checked={isAxis} onChange={(e) => setIsAxis(e.target.checked)} className="h-4 w-4 accent-[#0F6B4E]" />
          <span>Use as Variant Combination Axis (generates separate SKUs)</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save Attribute' : 'Create Attribute'}</Button>
        </div>
      </form>
    </Modal>
  );
}

