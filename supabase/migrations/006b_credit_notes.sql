-- Migration 006b: Sale Items, Sale Payments & Credit Notes (Returns)

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  product_name VARCHAR(200) NOT NULL,
  variant_name VARCHAR(160) NOT NULL DEFAULT '',
  sku VARCHAR(80) NOT NULL DEFAULT '',
  barcode VARCHAR(80) NOT NULL DEFAULT '',
  hsn_code VARCHAR(20) NOT NULL DEFAULT '',
  unit_code VARCHAR(16) NOT NULL DEFAULT 'pcs',
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  returned_qty NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (returned_qty >= 0),
  catalogue_price NUMERIC(12,2) NOT NULL,
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  mrp NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  unit_cost_at_sale NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (unit_cost_at_sale >= 0),
  line_cost_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (line_cost_total >= 0),
  tax_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
  supply_nature VARCHAR(20) NOT NULL DEFAULT 'taxable',
  discount_type VARCHAR(16) NOT NULL DEFAULT 'fixed'
    CHECK (discount_type IN ('fixed', 'percent')),
  discount_input NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  allocated_invoice_discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  price_overridden BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_variant ON sale_items(variant_id);

CREATE TABLE IF NOT EXISTS sale_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  payment_method VARCHAR(40) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reference VARCHAR(120) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idempotency_key VARCHAR(100) UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);

CREATE TABLE IF NOT EXISTS credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number VARCHAR(64) NOT NULL UNIQUE,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  original_invoice_number VARCHAR(64) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name VARCHAR(160) NOT NULL DEFAULT 'Walk-in Customer',
  customer_gstin VARCHAR(20) NOT NULL DEFAULT '',
  place_of_supply VARCHAR(100) NOT NULL DEFAULT '',
  is_inter_state BOOLEAN NOT NULL DEFAULT FALSE,
  credit_note_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  round_off NUMERIC(8,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL CHECK (total_amount > 0),
  restocked_cost_reversal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  refund_method VARCHAR(40) NOT NULL DEFAULT 'cash',
  refund_reference VARCHAR(120) NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key VARCHAR(100) UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_notes_date ON credit_notes(credit_note_date DESC);
CREATE INDEX IF NOT EXISTS idx_credit_notes_sale ON credit_notes(sale_id);

CREATE TABLE IF NOT EXISTS credit_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_id UUID NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
  sale_item_id UUID NOT NULL REFERENCES sale_items(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  product_name VARCHAR(200) NOT NULL,
  variant_name VARCHAR(160) NOT NULL DEFAULT '',
  hsn_code VARCHAR(20) NOT NULL DEFAULT '',
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  restock_condition VARCHAR(20) NOT NULL DEFAULT 'good'
    CHECK (restock_condition IN ('good', 'damaged')),
  unit_cost_at_sale NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(12,2) NOT NULL
);
