-- Migration 001a: Singleton Shop Settings (Single-Shop Isolation)
-- Note: gen_random_uuid() is native in PostgreSQL 13+ / Supabase PostgreSQL.

CREATE TABLE IF NOT EXISTS shop_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  shop_name VARCHAR(160) NOT NULL DEFAULT 'Retail Store',
  legal_name VARCHAR(200) NOT NULL DEFAULT '',
  business_type VARCHAR(40) NOT NULL DEFAULT 'general'
    CHECK (business_type IN ('clothing', 'footwear', 'grocery', 'electronics', 'cosmetics', 'jewellery', 'general')),
  tagline VARCHAR(200) NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  address_line1 VARCHAR(255) NOT NULL DEFAULT '',
  address_line2 VARCHAR(255) NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT '',
  state VARCHAR(100) NOT NULL DEFAULT 'Maharashtra',
  state_code VARCHAR(4) NOT NULL DEFAULT '27',
  pincode VARCHAR(16) NOT NULL DEFAULT '',
  country VARCHAR(80) NOT NULL DEFAULT 'India',
  phone VARCHAR(30) NOT NULL DEFAULT '',
  alt_phone VARCHAR(30) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL DEFAULT '',
  website VARCHAR(255) NOT NULL DEFAULT '',
  gst_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  gstin VARCHAR(20) NOT NULL DEFAULT '',
  gst_registration_type VARCHAR(24) NOT NULL DEFAULT 'regular'
    CHECK (gst_registration_type IN ('regular', 'composition', 'unregistered')),
  currency_code VARCHAR(8) NOT NULL DEFAULT 'INR',
  currency_symbol VARCHAR(8) NOT NULL DEFAULT '₹',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  invoice_prefix VARCHAR(16) NOT NULL DEFAULT 'INV',
  credit_note_prefix VARCHAR(16) NOT NULL DEFAULT 'CN',
  purchase_prefix VARCHAR(16) NOT NULL DEFAULT 'PUR',
  purchase_return_prefix VARCHAR(16) NOT NULL DEFAULT 'PRN',
  barcode_prefix VARCHAR(12) NOT NULL DEFAULT '200',
  round_off_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allow_negative_stock_global BOOLEAN NOT NULL DEFAULT FALSE,
  max_staff_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00
    CHECK (max_staff_discount_percent >= 0 AND max_staff_discount_percent <= 100),
  manager_max_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 25.00
    CHECK (manager_max_discount_percent >= 0 AND manager_max_discount_percent <= 100),
  min_margin_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00
    CHECK (min_margin_percent >= 0 AND min_margin_percent <= 100),
  below_cost_policy VARCHAR(24) NOT NULL DEFAULT 'manager_pin'
    CHECK (below_cost_policy IN ('block', 'manager_pin', 'warn', 'allow')),
  duplicate_customer_policy VARCHAR(32) NOT NULL DEFAULT 'phone_unique'
    CHECK (duplicate_customer_policy IN ('phone_unique', 'phone_or_email_unique', 'allow')),
  upi_vpa VARCHAR(120) NOT NULL DEFAULT '',
  invoice_template_config JSONB NOT NULL DEFAULT '{"paperSize":"a4","thermalWidth":"80mm","showLogo":true,"showHsn":true,"showTaxBreakdown":true,"showDiscountLine":true,"showCustomerBalance":true,"showUpiQr":true,"headerNote":"","termsAndConditions":"Goods once sold can be exchanged within 7 days with original invoice.","footerText":"Thank you for shopping with us!"}'::jsonb,
  barcode_label_config JSONB NOT NULL DEFAULT '{"layout":"38x25mm","columns":2,"showShopName":true,"showProductName":true,"showVariantAttributes":true,"showMrp":true,"showSellingPrice":true,"showSku":false}'::jsonb,
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_config_encrypted TEXT NOT NULL DEFAULT '',
  whatsapp_public_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  birthday_automation_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  birthday_send_hour INTEGER NOT NULL DEFAULT 9 CHECK (birthday_send_hour >= 0 AND birthday_send_hour <= 23),
  birthday_template_name VARCHAR(120) NOT NULL DEFAULT '',
  birthday_discount_note VARCHAR(200) NOT NULL DEFAULT '',
  backup_retention_count INTEGER NOT NULL DEFAULT 30 CHECK (backup_retention_count >= 1 AND backup_retention_count <= 365),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
