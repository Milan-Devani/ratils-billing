import React, { useEffect, useState } from 'react';
import { Edit3, Printer, History, Boxes, Package } from 'lucide-react';
import { Drawer } from '../../components/ui/Modal';
import { Badge, Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Skeleton, ErrorState } from '../../components/ui/States';
import { apiClient } from '../../lib/api';
import { formatINR, formatNumber, formatDateIN } from '../../lib/format';

export function ProductDetailDrawer({ productId, open, onClose, canWrite = false, canSeeCost = false, onEdit, onPrintLabels }) {
  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !productId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    apiClient
      .get(`/products/${productId}`)
      .then((res) => { if (active) setProduct(res.data.data); })
      .catch((err) => { if (active) setError(err.message || 'Could not load product details.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, productId]);

  return renderProductDetailContent({ open, onClose, product, loading, error, canWrite, canSeeCost, onEdit, onPrintLabels });
}

function renderProductDetailContent({ open, onClose, product, loading, error, canWrite, canSeeCost, onEdit, onPrintLabels }) {
  const totalStock = (product?.variants || []).reduce((acc, v) => acc + Number(v.stock_qty || 0), 0);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={product?.name || 'Product Details'}
      subtitle={product ? `${product.category_name || 'Uncategorized'} • ${product.brand || 'No Brand'}` : ''}
      footer={
        product ? (
          <div className="flex gap-2">
            {canWrite ? <Button size="sm" variant="outline" leftIcon={Edit3} className="flex-1" onClick={() => onEdit?.(product)}>Edit Product</Button> : null}
            <Button size="sm" leftIcon={Printer} className="flex-1" onClick={() => onPrintLabels?.(product)}>Print Labels</Button>
          </div>
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-44 w-full" /></div>
      ) : error ? (
        <ErrorState message={error} />
      ) : product ? (
        <div className="space-y-4">
          <Card className="p-3.5 bg-[#F8F7F4]/70 space-y-2 text-xs">
            <div className="flex items-center gap-3">
              {product.image_url ? (
                <img src={product.image_url} alt={product.name} className="h-14 w-14 rounded-lg object-cover border border-[#E5E2DC]" />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#E6F4EE] text-[#0F6B4E]"><Package className="h-6 w-6" /></div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Badge variant={product.status === 'active' ? 'success' : 'neutral'}>{product.status}</Badge>
                  <Badge variant="brand">{product.has_variants ? 'Multi-Variant' : 'Simple Product'}</Badge>
                </div>
                <p className="mt-1 text-[#525866] line-clamp-2">{product.description || 'No description.'}</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-[#E5E2DC] pt-2 text-center">
              <div><div className="text-[#525866]">Unit</div><div className="font-semibold uppercase">{product.unit_code}</div></div>
              <div><div className="text-[#525866]">GST</div><div className="font-mono-num font-semibold">{Number(product.gst_rate)}%</div></div>
              <div><div className="text-[#525866]">Stock</div><div className="font-mono-num font-semibold text-[#0F6B4E]">{formatNumber(totalStock)} {product.unit_code}</div></div>
            </div>
          </Card>

          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
              <Boxes className="h-3.5 w-3.5 text-[#0F6B4E]" /><span>SKUs & Stock ({product.variants?.length || 0})</span>
            </h4>
            <div className="mt-2 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
              {(product.variants || []).map((v) => (
                <div key={v.id} className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#14181F]">{v.variant_name}</span>
                    <Badge variant={Number(v.stock_qty) <= 0 ? 'danger' : Number(v.stock_qty) <= Number(v.low_stock_threshold) ? 'warning' : 'success'}>
                      {formatNumber(v.stock_qty)} in stock
                    </Badge>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 font-mono-num text-[#525866]">
                    <span>SKU: {v.sku}</span><span>Barcode: {v.barcode || 'Not set'}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 font-mono-num pt-0.5">
                    <span>Sell: <strong className="text-[#14181F]">{formatINR(v.selling_price)}</strong> (MRP {formatINR(v.mrp)})</span>
                    {canSeeCost && v.purchase_price !== undefined ? <span>Cost: {formatINR(v.purchase_price)}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {(product.price_history || []).length > 0 ? (
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#525866]">
                <History className="h-3.5 w-3.5 text-[#0F6B4E]" /><span>Price History</span>
              </h4>
              <div className="mt-2 divide-y divide-[#E5E2DC] rounded-lg border border-[#E5E2DC]">
                {product.price_history.slice(0, 5).map((ph) => (
                  <div key={ph.id} className="p-2.5 text-xs">
                    <div className="flex justify-between font-medium text-[#14181F]">
                      <span>{ph.sku}</span><span className="font-mono-num text-[11px] text-[#6E7687]">{formatDateIN(ph.created_at, true)}</span>
                    </div>
                    <div className="mt-0.5 font-mono-num text-[#525866]">
                      Sell: {formatINR(ph.old_selling_price)} → <strong className="text-[#14181F]">{formatINR(ph.new_selling_price)}</strong>
                      {canSeeCost && ph.new_purchase_price !== undefined ? ` • Cost: ${formatINR(ph.old_purchase_price)} → ${formatINR(ph.new_purchase_price)}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  );
}

