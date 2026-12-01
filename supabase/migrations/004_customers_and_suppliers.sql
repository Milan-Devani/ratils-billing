-- Migration 004: Customers, Customer Groups, Suppliers & Financial Ledgers

CREATE TABLE IF NOT EXISTS customer_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00
    CHECK (discount_percent >= 0 AND discount_percent <= 100),
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  alt_phone VARCHAR(30) NOT NULL DEFAULT '',
  email VARCHAR(160),
  date_of_birth DATE,
  anniversary_date DATE,
  gender VARCHAR(20) NOT NULL DEFAULT '',
  company_name VARCHAR(200) NOT NULL DEFAULT '',
  gstin VARCHAR(20) NOT NULL DEFAULT '',
  gst_type VARCHAR(24) NOT NULL DEFAULT 'consumer'
    CHECK (gst_type IN ('consumer', 'regular', 'composition', 'unregistered')),
  address TEXT NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT '',
  state VARCHAR(100) NOT NULL DEFAULT '',
  state_code VARCHAR(4) NOT NULL DEFAULT '',
  pincode VARCHAR(16) NOT NULL DEFAULT '',
  group_id UUID REFERENCES customer_groups(id) ON DELETE SET NULL,
  credit_limit NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  opening_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  outstanding_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_spent NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_visits INTEGER NOT NULL DEFAULT 0,
  last_purchase_at TIMESTAMPTZ,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_opt_in_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'blocked')),
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name_lower ON customers(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_customers_dob ON customers(EXTRACT(MONTH FROM date_of_birth), EXTRACT(DAY FROM date_of_birth))
  WHERE date_of_birth IS NOT NULL;

CREATE TABLE IF NOT EXISTS customer_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  entry_type VARCHAR(32) NOT NULL
    CHECK (entry_type IN ('opening', 'sale_credit', 'payment_received', 'credit_note', 'sale_cancel', 'adjustment')),
  debit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (debit_amount >= 0),
  credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (credit_amount >= 0),
  balance_after NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(40),
  reference_type VARCHAR(40),
  reference_id UUID,
  reference_number VARCHAR(64),
  idempotency_key VARCHAR(100) UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_ledger_customer ON customer_ledger(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  contact_person VARCHAR(120) NOT NULL DEFAULT '',
  phone VARCHAR(30) NOT NULL,
  alt_phone VARCHAR(30) NOT NULL DEFAULT '',
  email VARCHAR(160),
  gstin VARCHAR(20) NOT NULL DEFAULT '',
  gst_type VARCHAR(24) NOT NULL DEFAULT 'unregistered'
    CHECK (gst_type IN ('regular', 'composition', 'unregistered')),
  address TEXT NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT '',
  state VARCHAR(100) NOT NULL DEFAULT '',
  state_code VARCHAR(4) NOT NULL DEFAULT '',
  pincode VARCHAR(16) NOT NULL DEFAULT '',
  payment_terms VARCHAR(40) NOT NULL DEFAULT 'immediate',
  opening_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payable_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_purchased NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_name_lower ON suppliers(LOWER(name));
CREATE INDEX IF NOT EXISTS idx_suppliers_phone ON suppliers(phone);

CREATE TABLE IF NOT EXISTS supplier_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  entry_type VARCHAR(32) NOT NULL
    CHECK (entry_type IN ('opening', 'purchase_bill', 'payment_made', 'purchase_return', 'adjustment')),
  credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (credit_amount >= 0),
  debit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (debit_amount >= 0),
  balance_after NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(40),
  reference_type VARCHAR(40),
  reference_id UUID,
  reference_number VARCHAR(64),
  idempotency_key VARCHAR(100) UNIQUE,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplier_ledger_supplier ON supplier_ledger(supplier_id, created_at DESC);
