-- Migration 010: Purchase Orders, Partial/Full Stock Receiving (GRN), Idempotent Payments & Stock Adjustments

-- 1. Expand purchases status enum & add other_charges + received_total tracking
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_status_check;
ALTER TABLE purchases
  ADD CONSTRAINT purchases_status_check
  CHECK (status IN ('draft', 'ordered', 'partially_received', 'received', 'returned', 'cancelled'));

ALTER TABLE purchases
  ADD COLUMN IF NOT EXISTS other_charges NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (other_charges >= 0),
  ADD COLUMN IF NOT EXISTS received_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (received_total >= 0);

UPDATE purchases
SET received_total = grand_total
WHERE status = 'received' AND received_total = 0 AND grand_total > 0;

-- 2. Track received_qty per purchase line item
ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS received_qty NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (received_qty >= 0);

UPDATE purchase_items pi
SET received_qty = pi.quantity
FROM purchases p
WHERE pi.purchase_id = p.id
  AND p.status = 'received'
  AND pi.received_qty = 0;

ALTER TABLE purchase_items DROP CONSTRAINT IF EXISTS purchase_items_received_le_qty_check;
ALTER TABLE purchase_items
  ADD CONSTRAINT purchase_items_received_le_qty_check
  CHECK (received_qty <= quantity);

-- 3. Goods Receipt Notes (GRN) header & line tables for partial/full receiving history
CREATE TABLE IF NOT EXISTS purchase_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number VARCHAR(64) NOT NULL UNIQUE,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  supplier_invoice_number VARCHAR(80) NOT NULL DEFAULT '',
  received_value NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (received_value >= 0),
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key VARCHAR(100) UNIQUE,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  received_by_name VARCHAR(120) NOT NULL DEFAULT 'Staff',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_receipts_purchase
  ON purchase_receipts(purchase_id, received_at DESC);

CREATE TABLE IF NOT EXISTS purchase_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
  purchase_item_id UUID NOT NULL REFERENCES purchase_items(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  received_qty NUMERIC(12,3) NOT NULL CHECK (received_qty > 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_value NUMERIC(12,2) NOT NULL DEFAULT 0.00
);

CREATE INDEX IF NOT EXISTS idx_purchase_receipt_items_receipt
  ON purchase_receipt_items(receipt_id);

-- 4. Add notes to purchase_payments
ALTER TABLE purchase_payments
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

-- 5. Expand stock_adjustments & stock_movements for 'loss' and idempotent adjustments
ALTER TABLE stock_adjustments DROP CONSTRAINT IF EXISTS stock_adjustments_adjustment_type_check;
ALTER TABLE stock_adjustments
  ADD CONSTRAINT stock_adjustments_adjustment_type_check
  CHECK (adjustment_type IN ('damage', 'loss', 'expired', 'recount', 'return_restock', 'manual_add', 'manual_deduct'));

ALTER TABLE stock_adjustments
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100) UNIQUE;

ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check;
ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_movement_type_check
  CHECK (movement_type IN ('opening', 'purchase', 'purchase_return', 'sale', 'sale_return', 'sale_cancel', 'damage', 'loss', 'expired', 'adjustment'));

CREATE INDEX IF NOT EXISTS idx_purchases_status_payment ON purchases(status, payment_status);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id, purchase_date DESC);

-- 6. Enable Row Level Security across all procurement & inventory child tables
ALTER TABLE purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_adjustment_items ENABLE ROW LEVEL SECURITY;
