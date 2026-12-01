-- Migration 007: Expenses, Meta WhatsApp Cloud API, Birthday Logs & Backups

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_number VARCHAR(64) NOT NULL UNIQUE,
  category_id UUID REFERENCES expense_categories(id) ON DELETE SET NULL,
  category_name VARCHAR(100) NOT NULL,
  title VARCHAR(200) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(40) NOT NULL DEFAULT 'cash',
  recipient_name VARCHAR(160) NOT NULL DEFAULT '',
  reference_number VARCHAR(100) NOT NULL DEFAULT '',
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  attachment_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  legacy_mongo_id VARCHAR(32),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_name VARCHAR(120) NOT NULL DEFAULT 'Staff',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);

CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose VARCHAR(40) NOT NULL
    CHECK (purpose IN ('invoice_pdf', 'payment_receipt', 'payment_reminder', 'birthday_greeting', 'custom')),
  name VARCHAR(120) NOT NULL,
  meta_template_name VARCHAR(120) NOT NULL,
  language_code VARCHAR(20) NOT NULL DEFAULT 'en',
  has_document_header BOOLEAN NOT NULL DEFAULT FALSE,
  body_preview TEXT NOT NULL DEFAULT '',
  variable_mapping JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'approved'
    CHECK (status IN ('approved', 'pending', 'disabled')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meta_template_name, language_code)
);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  recipient_phone VARCHAR(30) NOT NULL,
  recipient_name VARCHAR(160) NOT NULL DEFAULT '',
  purpose VARCHAR(40) NOT NULL,
  template_name VARCHAR(120) NOT NULL DEFAULT '',
  language_code VARCHAR(20) NOT NULL DEFAULT 'en',
  reference_type VARCHAR(40) NOT NULL DEFAULT '',
  reference_id UUID,
  payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_message_id VARCHAR(160),
  status VARCHAR(24) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped_unconfigured', 'skipped_no_consent')),
  error_code VARCHAR(64) NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key VARCHAR(120) NOT NULL UNIQUE,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_created ON whatsapp_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_provider_id ON whatsapp_messages(provider_message_id)
  WHERE provider_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS birthday_greetings_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  greeting_year INTEGER NOT NULL,
  whatsapp_message_id UUID REFERENCES whatsapp_messages(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'sent',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, greeting_year)
);

CREATE TABLE IF NOT EXISTS backup_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_name VARCHAR(120) NOT NULL,
  backup_type VARCHAR(24) NOT NULL DEFAULT 'manual'
    CHECK (backup_type IN ('manual', 'pre_restore', 'scheduled')),
  schema_version VARCHAR(32) NOT NULL,
  row_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  sha256_checksum VARCHAR(64) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  file_path TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
