-- Migration 012: Customer Search/Duplicate Indexes & RLS Completion

CREATE INDEX IF NOT EXISTS idx_customers_email_lower
  ON customers (LOWER(email))
  WHERE email IS NOT NULL AND email <> '';

CREATE INDEX IF NOT EXISTS idx_customers_gstin
  ON customers (gstin)
  WHERE gstin IS NOT NULL AND gstin <> '';

CREATE INDEX IF NOT EXISTS idx_customers_status_created
  ON customers (status, created_at DESC);

ALTER TABLE customer_groups ENABLE ROW LEVEL SECURITY;
