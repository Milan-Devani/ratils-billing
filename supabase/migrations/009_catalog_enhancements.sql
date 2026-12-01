-- Migration 009: Catalog Enhancements (Category Image, Product Type, Variant GST Override, Indexes & RLS)

ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS product_type VARCHAR(24) NOT NULL DEFAULT 'standard'
    CHECK (product_type IN ('standard', 'variant', 'weighted', 'service'));

UPDATE products
SET product_type = 'variant'
WHERE has_variants = TRUE AND product_type = 'standard';

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS gst_rate_override NUMERIC(5,2)
    CHECK (gst_rate_override IS NULL OR (gst_rate_override >= 0 AND gst_rate_override <= 100));

-- Prevent duplicate active/inactive product names (archived products remain exempt)
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_name_active_unique
  ON products (LOWER(name)) WHERE status <> 'archived';

CREATE INDEX IF NOT EXISTS idx_products_brand_lower ON products (LOWER(brand));
CREATE INDEX IF NOT EXISTS idx_products_type_status ON products (product_type, status);
CREATE INDEX IF NOT EXISTS idx_variants_name_lower ON product_variants (LOWER(variant_name));

-- Ensure Manager can also delete unused/reassigned categories while Inventory Staff cannot delete
UPDATE roles
SET permissions = jsonb_set(permissions, '{categories,delete}', 'true'::jsonb, true)
WHERE role_key = 'manager';

-- Enable Row Level Security across remaining catalog lookup/history tables
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_slabs ENABLE ROW LEVEL SECURITY;
ALTER TABLE category_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
