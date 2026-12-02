-- Migration 011: POS Return Restock Confirmation Flag, Indexes & RLS Completion

ALTER TABLE credit_note_items
  ADD COLUMN IF NOT EXISTS restocked BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE credit_note_items
SET restocked = (restock_condition = 'good');

CREATE INDEX IF NOT EXISTS idx_sales_payment_method ON sales(primary_payment_method, sale_date DESC);

-- Ensure Row Level Security is enabled on remaining POS lookup/child tables
ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_note_items ENABLE ROW LEVEL SECURITY;
