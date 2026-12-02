-- Migration 013: Expenses Category Index & Complete RLS on Remaining Tables

CREATE INDEX IF NOT EXISTS idx_expenses_category_date
  ON expenses (category_id, expense_date DESC);

ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE birthday_greetings_log ENABLE ROW LEVEL SECURITY;
