-- Migration 006a: Payment Methods, POS Sales, Sale Items & Sale Payments

CREATE TABLE IF NOT EXISTS payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(60) NOT NULL,
  method_type VARCHAR(24) NOT NULL DEFAULT 'other'
    CHECK (method_type IN ('cash', 'upi', 'card', 'bank_transfer', 'credit', 'other')),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(64) NOT NULL UNIQUE,
  sale_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  customer_id UUID REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name VARCHAR(160) NOT NULL DEFAULT 'Walk-in Customer',
  customer_phone VARCHAR(30) NOT NULL DEFAULT '',
  customer_gstin VARCHAR(20) NOT NULL DEFAULT '',
  customer_company_name VARCHAR(200) NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL DEFAULT '',
  customer_state VARCHAR(100) NOT NULL DEFAULT '',
  place_of_supply VARCHAR(100) NOT NULL DEFAULT '',
  is_inter_state BOOLEAN NOT NULL DEFAULT FALSE,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_discount_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  invoice_discount_type VARCHAR(16) NOT NULL DEFAULT 'fixed'
    CHECK (invoice_discount_type IN ('fixed', 'percent')),
  invoice_discount_input NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  invoice_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  round_off NUMERIC(8,2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (grand_total >= 0),
  total_historical_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_historical_cost >= 0),
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (balance_due >= 0),
  cash_tendered NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  change_returned NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  returned_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'paid'
    CHECK (payment_status IN ('paid', 'partial', 'unpaid', 'refunded', 'cancelled')),
  primary_payment_method VARCHAR(40) NOT NULL DEFAULT 'cash',
  status VARCHAR(20) NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'partial_return', 'returned', 'cancelled')),
  below_cost_warning BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key VARCHAR(100) UNIQUE,
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(120) NOT NULL DEFAULT 'Staff',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status, payment_status);
