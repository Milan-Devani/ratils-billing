-- Migration 002: Units, Tax Slabs, Categories & Configurable Attributes

CREATE TABLE IF NOT EXISTS units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(16) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  allow_decimal BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tax_slabs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(60) NOT NULL UNIQUE,
  rate NUMERIC(5,2) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  cgst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (cgst_rate >= 0),
  sgst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (sgst_rate >= 0),
  igst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (igst_rate >= 0),
  cess_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(140) NOT NULL UNIQUE,
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  default_gst_rate NUMERIC(5,2)
    CHECK (default_gst_rate IS NULL OR (default_gst_rate >= 0 AND default_gst_rate <= 100)),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  legacy_mongo_id VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_name_lower ON categories (LOWER(name));

CREATE TABLE IF NOT EXISTS attribute_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL,
  code VARCHAR(80) NOT NULL UNIQUE,
  vertical VARCHAR(40) NOT NULL DEFAULT 'custom'
    CHECK (vertical IN ('clothing', 'footwear', 'electronics', 'grocery', 'cosmetics', 'jewellery', 'custom')),
  input_type VARCHAR(24) NOT NULL DEFAULT 'select'
    CHECK (input_type IN ('select', 'text', 'number', 'date', 'color')),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  unit_label VARCHAR(24) NOT NULL DEFAULT '',
  is_variant_axis BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS category_attributes (
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  attribute_id UUID NOT NULL REFERENCES attribute_definitions(id) ON DELETE CASCADE,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, attribute_id)
);
