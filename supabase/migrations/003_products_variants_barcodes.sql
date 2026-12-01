-- Migration 003: Products, Multi-Attribute Variants, Barcodes & Price History

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  slug VARCHAR(220) NOT NULL,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  brand VARCHAR(120) NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  hsn_code VARCHAR(20) NOT NULL DEFAULT '',
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
  tax_inclusive BOOLEAN NOT NULL DEFAULT TRUE,
  supply_nature VARCHAR(20) NOT NULL DEFAULT 'taxable'
    CHECK (supply_nature IN ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  unit_code VARCHAR(16) NOT NULL DEFAULT 'pcs' REFERENCES units(code) ON UPDATE CASCADE,
  track_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  allow_negative_stock BOOLEAN NOT NULL DEFAULT FALSE,
  has_variants BOOLEAN NOT NULL DEFAULT FALSE,
  custom_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  image_url TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'archived')),
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_status_name ON products(status, LOWER(name));

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_name VARCHAR(160) NOT NULL DEFAULT 'Default',
  sku VARCHAR(80) NOT NULL,
  barcode VARCHAR(80),
  gtin14 VARCHAR(14),
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (purchase_price >= 0),
  weighted_avg_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (weighted_avg_cost >= 0),
  mrp NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (mrp >= 0),
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (selling_price >= 0),
  stock_qty NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  low_stock_threshold NUMERIC(12,3) NOT NULL DEFAULT 5.000 CHECK (low_stock_threshold >= 0),
  batch_number VARCHAR(60) NOT NULL DEFAULT '',
  mfg_date DATE,
  expiry_date DATE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'archived')),
  legacy_mongo_id VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_variants_sku_unique ON product_variants (UPPER(sku));
CREATE UNIQUE INDEX IF NOT EXISTS idx_variants_barcode_unique
  ON product_variants (barcode) WHERE barcode IS NOT NULL AND barcode <> '';
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_variants_stock ON product_variants(status, stock_qty);
CREATE INDEX IF NOT EXISTS idx_variants_attributes_gin ON product_variants USING GIN (attributes);

CREATE TABLE IF NOT EXISTS variant_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  barcode VARCHAR(80) NOT NULL UNIQUE,
  barcode_type VARCHAR(24) NOT NULL DEFAULT 'CODE128',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  old_purchase_price NUMERIC(12,2),
  new_purchase_price NUMERIC(12,2),
  old_selling_price NUMERIC(12,2),
  new_selling_price NUMERIC(12,2),
  old_mrp NUMERIC(12,2),
  new_mrp NUMERIC(12,2),
  reason VARCHAR(120) NOT NULL DEFAULT 'manual_update',
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_history_variant ON price_history(variant_id, created_at DESC);
