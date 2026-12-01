import React, { useEffect, useState } from 'react';
import { Wand2, Barcode, Plus, Trash2, Layers } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { ImageUploader } from '../../components/catalog/ImageUploader';
import { apiClient } from '../../lib/api';

const EMPTY_VARIANT = () => ({
  variant_name: 'Default',
  sku: '',
  barcode: '',
  attributes: {},
  purchase_price: '0',
  mrp: '0',
  selling_price: '0',
  gst_rate_override: '',
  stock_qty: '0',
  low_stock_threshold: '5',
  status: 'active',
});

export function ProductFormModal({
  open,
  onClose,
  editingProduct = null,
  categories = [],
  units = [],
  attributes = [],
  canSeeCost = true,
  onSaved,
}) {
  const isEdit = Boolean(editingProduct);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [productType, setProductType] = useState('standard');
  const [unitCode, setUnitCode] = useState('pcs');
  const [hsnCode, setHsnCode] = useState('');
  const [gstRate, setGstRate] = useState('5');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [status, setStatus] = useState('active');
  const [variants, setVariants] = useState([EMPTY_VARIANT()]);

  const [axis1, setAxis1] = useState('Size');
  const [axis1Vals, setAxis1Vals] = useState('M, L, XL');
  const [axis2, setAxis2] = useState('Color');
  const [axis2Vals, setAxis2Vals] = useState('Maroon, Navy');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingProduct) {
      setName(editingProduct.name || '');
      setCategoryId(editingProduct.category_id || '');
      setBrand(editingProduct.brand || '');
      setProductType(editingProduct.has_variants ? 'variant' : editingProduct.product_type || 'standard');
      setUnitCode(editingProduct.unit_code || 'pcs');
      setHsnCode(editingProduct.hsn_code || '');
      setGstRate(String(editingProduct.gst_rate ?? 5));
      setDescription(editingProduct.description || '');
      setImageUrl(editingProduct.image_url || '');
      setStatus(editingProduct.status || 'active');
      setVariants(
        (editingProduct.variants || []).length
          ? editingProduct.variants.map((v) => ({
              id: v.id,
              variant_name: v.variant_name || 'Default',
              sku: v.sku || '',
              barcode: v.barcode || '',
              attributes: v.attributes || {},
              purchase_price: String(v.purchase_price ?? 0),
              mrp: String(v.mrp ?? v.selling_price ?? 0),
              selling_price: String(v.selling_price ?? 0),
              gst_rate_override: v.gst_rate_override != null ? String(v.gst_rate_override) : '',
              stock_qty: String(v.stock_qty ?? 0),
              low_stock_threshold: String(v.low_stock_threshold ?? 5),
              status: v.status || 'active',
            }))
          : [EMPTY_VARIANT()]
      );
    } else {
      setName('');
      setCategoryId(categories[0]?.id || '');
      setBrand('');
      setProductType('standard');
      setUnitCode('pcs');
      setHsnCode('');
      setGstRate('5');
      setDescription('');
      setImageUrl('');
      setStatus('active');
      setVariants([EMPTY_VARIANT()]);
    }
  }, [open, editingProduct, categories]);

  return renderProductFormBody({
    open, onClose, isEdit, editingProduct, categories, units, attributes, canSeeCost, onSaved,
    name, setName, categoryId, setCategoryId, brand, setBrand, productType, setProductType,
    unitCode, setUnitCode, hsnCode, setHsnCode, gstRate, setGstRate, description, setDescription,
    imageUrl, setImageUrl, status, setStatus, variants, setVariants,
    axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
    saving, setSaving, error, setError,
  });
}

function renderProductFormBody(ctx) {
  const {
    open, onClose, isEdit, editingProduct, categories, units, canSeeCost, onSaved,
    name, setName, categoryId, setCategoryId, brand, setBrand, productType, setProductType,
    unitCode, setUnitCode, hsnCode, setHsnCode, gstRate, setGstRate, description, setDescription,
    imageUrl, setImageUrl, status, setStatus, variants, setVariants,
    axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
    saving, setSaving, error, setError,
  } = ctx;

  const isMulti = productType === 'variant';

  const updateVar = (idx, key, val) => {
    setVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, [key]: val } : v)));
  };

  const generateMatrix = () => {
    const v1 = axis1Vals.split(',').map((s) => s.trim()).filter(Boolean);
    const v2 = axis2Vals.split(',').map((s) => s.trim()).filter(Boolean);
    if (!v1.length) return;
    const base = variants[0] || EMPTY_VARIANT();
    const combos = [];
    for (const a of v1) {
      if (v2.length && axis2.trim()) {
        for (const b of v2) {
          combos.push({
            ...EMPTY_VARIANT(),
            variant_name: `${a} / ${b}`,
            attributes: { [axis1.trim() || 'Option 1']: a, [axis2.trim()]: b },
            purchase_price: base.purchase_price,
            mrp: base.mrp,
            selling_price: base.selling_price,
            low_stock_threshold: base.low_stock_threshold,
          });
        }
      } else {
        combos.push({
          ...EMPTY_VARIANT(),
          variant_name: a,
          attributes: { [axis1.trim() || 'Option']: a },
          purchase_price: base.purchase_price,
          mrp: base.mrp,
          selling_price: base.selling_price,
          low_stock_threshold: base.low_stock_threshold,
        });
      }
    }
    setVariants(combos);
  };

  const autoFillSkus = async () => {
    try {
      const catName = categories.find((c) => c.id === categoryId)?.name || '';
      const res = await apiClient.post('/products/generate-sku', {
        name,
        brand,
        category_name: catName,
        attributes_list: variants.map((v) => v.attributes || {}),
      });
      const skus = res.data?.data?.skus || [];
      setVariants((prev) => prev.map((v, i) => ({ ...v, sku: v.sku || skus[i] || '' })));
    } catch (err) {
      setError(err.message);
    }
  };

  const autoFillBarcodes = async () => {
    try {
      const missingCount = variants.filter((v) => !v.barcode).length || 1;
      const res = await apiClient.post('/barcodes/generate', { count: missingCount });
      const codes = (res.data?.data || []).map((x) => x.barcode);
      setVariants((prev) => {
        let ptr = 0;
        return prev.map((v) => {
          if (v.barcode) return v;
          const next = codes[ptr] || '';
          ptr += 1;
          return { ...v, barcode: next };
        });
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name,
        category_id: categoryId || null,
        brand,
        product_type: productType,
        unit_code: unitCode,
        hsn_code: hsnCode,
        gst_rate: Number(gstRate || 0),
        description,
        image_url: imageUrl,
        status,
        variants: variants.map((v, idx) => ({
          ...(v.id ? { id: v.id } : {}),
          variant_name: isMulti ? v.variant_name || `Variant ${idx + 1}` : 'Default',
          sku: v.sku,
          barcode: v.barcode,
          attributes: isMulti ? v.attributes : {},
          purchase_price: Number(v.purchase_price || 0),
          mrp: Number(v.mrp || v.selling_price || 0),
          selling_price: Number(v.selling_price || 0),
          gst_rate_override: v.gst_rate_override === '' ? null : Number(v.gst_rate_override),
          ...(!v.id ? { stock_qty: Number(v.stock_qty || 0) } : {}),
          low_stock_threshold: Number(v.low_stock_threshold || 0),
          status: v.status || 'active',
        })),
      };
      if (isEdit) await apiClient.put(`/products/${editingProduct.id}`, payload);
      else await apiClient.post('/products', payload);
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not save product.');
    } finally {
      setSaving(false);
    }
  };

  return renderProductFormModalMarkup({
    open, onClose, isEdit, editingProduct, categories, units, canSeeCost, isMulti,
    name, setName, categoryId, setCategoryId, brand, setBrand, productType, setProductType,
    unitCode, setUnitCode, hsnCode, setHsnCode, gstRate, setGstRate, description, setDescription,
    imageUrl, setImageUrl, status, setStatus, variants, setVariants, updateVar,
    axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
    generateMatrix, autoFillSkus, autoFillBarcodes, handleSubmit, saving, error,
  });
}


function renderProductFormModalMarkup(p) {
  const {
    open, onClose, isEdit, editingProduct, categories, units, canSeeCost, isMulti,
    name, setName, categoryId, setCategoryId, brand, setBrand, productType, setProductType,
    unitCode, setUnitCode, hsnCode, setHsnCode, gstRate, setGstRate, description, setDescription,
    imageUrl, setImageUrl, status, setStatus, variants, setVariants, updateVar,
    axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
    generateMatrix, autoFillSkus, autoFillBarcodes, handleSubmit, saving, error,
  } = p;

  const catOpts = [{ value: '', label: 'Uncategorized' }, ...categories.map((c) => ({ value: c.id, label: c.name }))];
  const unitOpts = units.length
    ? units.map((u) => ({ value: u.code, label: `${u.name} (${u.code})` }))
    : [{ value: 'pcs', label: 'Pieces (pcs)' }, { value: 'kg', label: 'Kilograms (kg)' }, { value: 'g', label: 'Grams (g)' }, { value: 'ltr', label: 'Litres (ltr)' }, { value: 'mtr', label: 'Metres (mtr)' }, { value: 'box', label: 'Boxes (box)' }];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit Product — ${editingProduct.name}` : 'Add New Product'}
      description="Supports both simple single-SKU products and multi-attribute variant matrices."
      size="xl"
      preventClose={saving}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error ? <div role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">{error}</div> : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input id="prd-name" label="Product Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Pure Silk Saree or Basmati Rice" wrapperClassName="sm:col-span-2" />
          <Select
            id="prd-type"
            label="Product Type"
            value={productType}
            onChange={(e) => {
              const next = e.target.value;
              setProductType(next);
              if (next !== 'variant' && variants.length > 1) setVariants([variants[0]]);
            }}
            options={[
              { value: 'standard', label: 'Simple Product (No Variants)' },
              { value: 'variant', label: 'Multi-Variant Product' },
              { value: 'weighted', label: 'Weighted / Loose Item' },
              { value: 'service', label: 'Service / Alteration' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Select id="prd-cat" label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} options={catOpts} />
          <Input id="prd-brand" label="Brand (Optional)" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g., Raymond, Haldiram" />
          <Select id="prd-unit" label="Unit of Measurement" value={unitCode} onChange={(e) => setUnitCode(e.target.value)} options={unitOpts} />
          <Select
            id="prd-gst"
            label="GST Rate %"
            value={gstRate}
            onChange={(e) => setGstRate(e.target.value)}
            options={[
              { value: '0', label: '0% GST' },
              { value: '3', label: '3% GST' },
              { value: '5', label: '5% GST' },
              { value: '12', label: '12% GST' },
              { value: '18', label: '18% GST' },
              { value: '28', label: '28% GST' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input id="prd-hsn" label="HSN / SAC Code" value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} placeholder="e.g., 6205" />
          <Select id="prd-status" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'active', label: 'Active (Sellable)' }, { value: 'inactive', label: 'Inactive (Hidden from POS)' }]} />
          <ImageUploader label="Product Image" value={imageUrl} onChange={setImageUrl} disabled={saving} />
        </div>

        <Textarea id="prd-desc" label="Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Material, care instructions, or packaging details..." />

        {renderVariantEditorSection({
          isEdit, isMulti, canSeeCost, variants, setVariants, updateVar,
          axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
          generateMatrix, autoFillSkus, autoFillBarcodes,
        })}

        <div className="flex justify-end gap-2.5 border-t border-[#E5E2DC] pt-3">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" loading={saving}>{isEdit ? 'Save Product Changes' : 'Create Product'}</Button>
        </div>
      </form>
    </Modal>
  );
}


function renderVariantEditorSection(p) {
  const {
    isEdit, isMulti, canSeeCost, variants, setVariants, updateVar,
    axis1, setAxis1, axis1Vals, setAxis1Vals, axis2, setAxis2, axis2Vals, setAxis2Vals,
    generateMatrix, autoFillSkus, autoFillBarcodes,
  } = p;

  return (
    <div className="space-y-3 rounded-xl border border-[#E5E2DC] bg-[#F8F7F4]/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#0F6B4E]" />
          <span className="text-sm font-semibold text-[#14181F]">
            {isMulti ? `Variants & Pricing (${variants.length})` : 'Pricing, SKU, Barcode & Stock'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" leftIcon={Wand2} onClick={autoFillSkus}>
            Generate SKU(s)
          </Button>
          <Button size="sm" variant="outline" leftIcon={Barcode} onClick={autoFillBarcodes}>
            Generate Code 128
          </Button>
          {isMulti ? (
            <Button size="sm" variant="secondary" leftIcon={Plus} onClick={() => setVariants((prev) => [...prev, EMPTY_VARIANT()])}>
              Add Variant Row
            </Button>
          ) : null}
        </div>
      </div>

      {isMulti && !isEdit ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 rounded-lg border border-[#E5E2DC] bg-white p-3 items-end">
          <Input id="mx-a1" label="Axis 1 (e.g. Size)" value={axis1} onChange={(e) => setAxis1(e.target.value)} />
          <Input id="mx-v1" label="Values (Comma-Sep)" value={axis1Vals} onChange={(e) => setAxis1Vals(e.target.value)} />
          <Input id="mx-a2" label="Axis 2 (e.g. Color)" value={axis2} onChange={(e) => setAxis2(e.target.value)} />
          <Input id="mx-v2" label="Values (Optional)" value={axis2Vals} onChange={(e) => setAxis2Vals(e.target.value)} />
          <Button size="md" variant="secondary" onClick={generateMatrix}>Build Combinations</Button>
        </div>
      ) : null}

      <div className="space-y-2.5">
        {variants.map((v, idx) => (
          <div key={v.id || idx} className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#E5E2DC] bg-white p-3 sm:grid-cols-6 items-end">
            {isMulti ? (
              <Input id={`vr-name-${idx}`} label="Variant Name" value={v.variant_name} onChange={(e) => updateVar(idx, 'variant_name', e.target.value)} />
            ) : null}
            <Input id={`vr-sku-${idx}`} label="SKU" value={v.sku} onChange={(e) => updateVar(idx, 'sku', e.target.value)} placeholder="Auto or custom" />
            <Input id={`vr-bc-${idx}`} label="Barcode (Code 128)" value={v.barcode} onChange={(e) => updateVar(idx, 'barcode', e.target.value)} placeholder="Scan or generate" />
            {canSeeCost ? (
              <Input id={`vr-cost-${idx}`} label="Purchase Price (₹)" type="number" min="0" step="0.01" value={v.purchase_price} onChange={(e) => updateVar(idx, 'purchase_price', e.target.value)} />
            ) : null}
            <Input id={`vr-mrp-${idx}`} label="MRP (₹)" type="number" min="0" step="0.01" value={v.mrp} onChange={(e) => updateVar(idx, 'mrp', e.target.value)} />
            <Input id={`vr-sell-${idx}`} label="Selling Price (₹)" type="number" min="0" step="0.01" required value={v.selling_price} onChange={(e) => updateVar(idx, 'selling_price', e.target.value)} />
            <Input
              id={`vr-stk-${idx}`}
              label={v.id ? 'Current Stock (Locked)' : 'Opening Stock'}
              type="number"
              step="0.001"
              value={v.stock_qty}
              disabled={Boolean(v.id)}
              onChange={(e) => updateVar(idx, 'stock_qty', e.target.value)}
              hint={v.id ? 'Use Inventory module' : ''}
            />
            <Input id={`vr-min-${idx}`} label="Min Stock Alert" type="number" min="0" step="1" value={v.low_stock_threshold} onChange={(e) => updateVar(idx, 'low_stock_threshold', e.target.value)} />
            {isMulti ? (
              <div className="flex items-center gap-2">
                <Input id={`vr-gst-${idx}`} label="GST Override %" type="number" min="0" max="100" value={v.gst_rate_override} onChange={(e) => updateVar(idx, 'gst_rate_override', e.target.value)} placeholder="Default" />
                {variants.length > 1 && !v.id ? (
                  <Button size="sm" variant="danger" leftIcon={Trash2} onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}>
                    Remove
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

