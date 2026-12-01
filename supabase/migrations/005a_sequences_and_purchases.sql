-- Migration 005a: Sequences, Supplier Purchases & Purchase Payments

CREATE TABLE IF NOT EXISTS invoice_sequences (
  sequence_key VARCHAR(64) PRIMARY KEY,
  prefix VARCHAR(24) NOT NULL,
  fiscal_period VARCHAR(16) NOT NULL DEFAULT '',
  last_value BIGINT NOT NULL DEFAULT 0,
  padding INTEGER NOT NULL DEFAULT 6,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number VARCHAR(64) NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_invoice_number VARCHAR(80) NOT NULL DEFAULT '',
  supplier_invoice_date DATE,
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  place_of_supply VARCHAR(60) NOT NULL DEFAULT '',
  is_inter_state BOOLEAN NOT NULL DEFAULT FALSE,
  itc_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  freight_charges NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  round_off NUMERIC(8,2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (grand_total >= 0),
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (balance_due >= 0),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('paid', 'partial', 'unpaid')),
  status VARCHAR(20) NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'cancelled')),
  attachment_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key VARCHAR(100) UNIQUE,
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_purchases_supplier_inv_unique
  ON purchases(supplier_id, UPPER(supplier_invoice_number))
  WHERE supplier_invoice_number IS NOT NULL AND supplier_invoice_number <> '' AND status <> 'cancelled';
CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  product_name VARCHAR(200) NOT NULL,
  variant_name VARCHAR(160) NOT NULL DEFAULT '',
  sku VARCHAR(80) NOT NULL DEFAULT '',
  hsn_code VARCHAR(20) NOT NULL DEFAULT '',
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
  returned_qty NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (returned_qty >= 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  new_mrp NUMERIC(12,2),
  new_selling_price NUMERIC(12,2),
  batch_number VARCHAR(60) NOT NULL DEFAULT '',
  expiry_date DATE
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);

CREATE TABLE IF NOT EXISTS purchase_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(40) NOT NULL DEFAULT 'cash',
  reference VARCHAR(100) NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idempotency_key VARCHAR(100) UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL
);
