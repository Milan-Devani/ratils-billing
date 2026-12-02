# Database Analysis & MongoDB-to-Supabase PostgreSQL Migration Plan

## 1. Audit of Existing MongoDB Usage in Posnic `api/`

Source-code inspection of `api/src/` identified **136 MongoDB collections** documented in `api/src/sync/collections.json` (30 synced operational collections, 95 local/infrastructure journals, 11 undecided collections) accessed through **two parallel drivers**:

1. **Mongoose 9.9.5 (`defineModel` in `api/src/db/model-registry.js`):** 18+ schemas (`Item`, `Sale`, `Variant`, `Category`, `Supplier`, `Receiving`, `ReceivingReturn`, `User`, `Token`, `Inventory`, `ActivityLog`, `EasyTable`, `Campaign`, `CampaignSend`, `Coupon`, `CouponRedemption`, `LoyaltyConfig`, `LoyaltyLedger`, `WhatsappTemplate`, etc.) relying on `pre('save')` / `post('save')` hooks and `mongoose-paginate-v2`.
2. **Native `mongodb` 7.7.0 Driver (`BaseModel` in `api/src/models/base.model.js` & `req.db.collection`):** Used by `CustomerModel`, `ExpenseModel`, `StockLogModel`, `RoleModel`, `DashboardModel`, `SettingModel`, `SaleRepository` (~6,700 LOC), `ReceivingsController`, `MessagingService`, `SpoilageService`, `InvoiceRepository`, and `TenantAwareSessionStore` (`connect-mongo`).

### Audited MongoDB Anti-Patterns & Defects to Eliminate
- **Embedded Mutable Arrays:** `sales.items[]`, `sales.items_return[]`, `sales.changes[]`, `sales.multi_payment` (mixed object/array!), and `receivings.items[]` require brittle `$unwind` + `$facet` + `$objectToArray` pipelines (100+ `.aggregate()` call sites) and prevent foreign-key integrity.
- **Inconsistent Data Types:** `stocklogs` stores `opening_balance`, `closing_balance`, and `item_quantity` as `String`; `sales.partial_check` mixes boolean `'true'` and `true`; `sales_total` and `company_price` use IEEE-754 floats instead of fixed-precision `NUMERIC`.
- **Missing Multi-Document Transactions:** Standalone `mongod` in Posnic does not wrap sale creation + stock deduction + stock log + customer credit ledger in a transaction.
- **Non-Database Uniqueness:** Barcode uniqueness (`utils/item-barcodes.js`) uses an in-memory JS `Map` lock (`withWriteLock`) rather than a database unique constraint.

---

## 2. Collection-to-PostgreSQL Relational Table Mapping

For our **single-shop-per-deployment** retail architecture (with `shop_id UUID` + optional `branch_id UUID` ready for future expansion), we replace sprawling document collections with **26 normalized PostgreSQL tables**:

| Posnic MongoDB Collection(s) | Target PostgreSQL Table(s) | Key Relational Improvements |
|---|---|---|
| `branches`, `settings`, `app_brand` | `shop_settings` | Single authoritative shop profile, GSTIN, currency, timezone, invoice/barcode/margin rules |
| `users`, `roles`, `user_sessions` | `roles`, `users`, `user_sessions`, `manager_approvals` | Strict FK `users.role_id -> roles.id`, hashed `manager_pin_hash`, `connect-pg-simple` / session table |
| `categories`, `variants` | `categories`, `attribute_definitions`, `category_attributes` | Hierarchical categories (`parent_id`) + typed/custom attributes per retail vertical |
| `items`, `inventoryitems`, `price_history` | `products`, `product_variants`, `variant_barcodes`, `price_history` | Clean parent `products` -> child `product_variants` (`UNIQUE(sku)`, `UNIQUE(barcode)`, `attributes JSONB`, `stock_qty NUMERIC(12,3)`, `weighted_avg_cost NUMERIC(12,2)`) |
| `stocklogs`, `spoilage_entries`, `inventory_counts` | `stock_movements`, `stock_adjustments`, `stock_adjustment_items` | Immutable ledger with `previous_qty`, `change_qty`, `new_qty`, `unit_cost`, `reason`, `reference_type`, `reference_id`, `created_by` |
| `suppliers` | `suppliers`, `supplier_ledger` | Optional `gstin` (supports unregistered vendors), running payable balance verified by ledger |
| `receivings`, `purchase_orders`, `receiving_return` | `purchases`, `purchase_items`, `purchase_payments`, `purchase_returns`, `purchase_return_items` | Normalized lines + payments; `UNIQUE(supplier_id, supplier_invoice_no)` |
| `customers`, `customer_category`, `transaction` | `customer_groups`, `customers`, `customer_ledger` | Adds `date_of_birth DATE`, `whatsapp_opt_in BOOLEAN`, partial unique indexes on phone/email |
| `sales`, `invoices`, `payment`, `payment_method` | `payment_methods`, `sales`, `sale_items`, `sale_payments`, `credit_notes`, `credit_note_items` | Immutable `unit_cost_at_sale`, GST component columns (`cgst_amount`, `sgst_amount`, `igst_amount`), `UNIQUE(invoice_number)`, `UNIQUE(idempotency_key)` |
| `grouptax`, `unit` | `tax_Slabs`, `units` | Seeded Indian GST slabs (0%, 3%, 5%, 12%, 18%, 28%) + retail units (`pcs`, `kg`, `g`, `ltr`, `mtr`, `pair`, `box`) |
| `expenses` | `expense_categories`, `expenses` | Indexed `expense_date`, `amount NUMERIC(12,2)`, receipt attachment path |
| `messaging_settings`, `messaging_events`, `whatsapp_outbox` | `whatsapp_templates`, `whatsapp_messages`, `birthday_greetings_log` | Meta Cloud API message log, webhook status tracking, `UNIQUE(customer_id, greeting_year)` |
| `activitylogs`, `audit`, `counters`, `recycle_bin` | `audit_logs`, `invoice_sequences`, `backup_snapshots` | Atomic PostgreSQL sequence rows (`UPDATE ... RETURNING`) & immutable JSONB before/after audit trail |

---

## 3. PostgreSQL Schema Design Principles, Constraints & JSONB Policy

1. **Strict Relational Columns First; Scoped JSONB Only Where Genuinely Dynamic:**
   - **Relational columns (`UUID`, `TEXT`, `NUMERIC(12,2)`, `NUMERIC(12,3)`, `BOOLEAN`, `TIMESTAMPTZ`, `DATE`):** All identifiers, prices, costs, discounts, tax rates/amounts, stock quantities, invoice numbers, payment splits, and status enums.
   - **Scoped `JSONB` (permitted by Section 3):**
     1. `product_variants.attributes` — e.g., `{"Size": "XL", "Color": "Maroon", "Fabric": "Cotton"}` validated against the product category's `attribute_definitions`, indexed with `GIN (attributes jsonb_path_ops)`.
     2. `audit_logs.before_state` & `audit_logs.after_state` — immutable snapshots of changed fields.
     3. `shop_settings.invoice_template_config` & `barcode_label_config` — layout toggles/margins validated by Zod on write.
2. **Database-Enforced Integrity Constraints & Indexes:**
   - `product_variants`: `UNIQUE (sku)`, `UNIQUE (barcode) WHERE barcode IS NOT NULL AND barcode <> ''`, `CHECK (selling_price >= 0 AND purchase_price >= 0)`, `CHECK (allow_negative_stock OR stock_qty >= 0)`.
   - `sales`: `UNIQUE (invoice_number)`, `UNIQUE (idempotency_key) WHERE idempotency_key IS NOT NULL`, `CHECK (grand_total >= 0 AND paid_amount >= 0)`.
   - `sale_items`: `product_id REFERENCES products(id) ON DELETE RESTRICT`, `variant_id REFERENCES product_variants(id) ON DELETE RESTRICT` (guarantees historical products can **never** be deleted, only archived).
   - Composite B-tree indexes on `sales(sale_date DESC)`, `sales(customer_id, sale_date DESC)`, `stock_movements(variant_id, created_at DESC)`, `purchases(purchase_date DESC)`, `expenses(expense_date DESC)`, and `pg_trgm` GIN indexes on `products.name`, `product_variants.sku`, and `customers.phone` for instant POS search.

---

## 4. Transactional Business Rules in PostgreSQL

- **POS Sale Transaction (`BEGIN ... COMMIT`):**
  1. Check `sales.idempotency_key`; if already committed, return existing invoice immediately.
  2. Lock all cart `product_variants` rows (`SELECT ... FOR UPDATE` ordered by `variant_id` to prevent deadlocks).
  3. Verify `stock_qty >= requested_qty` (unless `allow_negative_stock` is enabled), verify server catalogue price, tax rate, discount caps, and minimum-margin / Manager PIN approval token.
  4. Snapshot `unit_cost_at_sale = variant.weighted_avg_cost` onto each `sale_items` row; compute exact CGST/SGST (intra-state) or IGST (inter-state) from shop GST state vs. customer place of supply.
  5. Allocate `invoice_number` atomically from `invoice_sequences`; insert `sales`, `sale_items`, `sale_payments`.
  6. Update `product_variants.stock_qty` and insert corresponding `stock_movements` rows (`previous_qty`, `change_qty`, `new_qty`).
  7. If `balance_due > 0`, insert `customer_ledger` debit and update `customers.outstanding_balance`; write `audit_logs` if any price/discount override occurred; `COMMIT`.
- **Weighted-Average Historical Cost on Purchase Receipt:**
  - When a purchase bill is received for quantity $Q_{\text{in}}$ at net unit cost $C_{\text{in}}$ with current positive stock $Q_{\text{old}}$ at cost $C_{\text{old}}$:
    $$C_{\text{new}} = \frac{(Q_{\text{old}} \times C_{\text{old}}) + (Q_{\text{in}} \times C_{\text{in}})}{Q_{\text{old}} + Q_{\text{in}}}$$
    (If $Q_{\text{old}} \le 0$, $C_{\text{new}} = C_{\text{in}}$.) Existing `sale_items.unit_cost_at_sale` on past invoices are **never** mutated.

---

## 5. Safe Migration, Reconciliation & Rollback Strategy

1. **Versioned SQL Migrations (`api/src/pg/migrations/`):** Recorded in `schema_migrations (version PRIMARY KEY, name, checksum, applied_at)`, executed inside a PostgreSQL transaction per migration file (`up` + documented `down` rollback).
2. **Legacy MongoDB Data Migration Pipeline (When Migrating Existing Posnic Shops):**
   - **Step 1 (Pre-flight Audit):** Dry-run reader scans MongoDB collections for orphan references, duplicate barcodes, negative stock on non-negative items, and string-typed numbers, outputting `migration-report.json`.
   - **Step 2 (Deterministic ID Mapping):** Maps MongoDB 24-hex `ObjectId`s to deterministic UUIDv5 values stored alongside `legacy_mongo_id` columns so re-runs are idempotent.
   - **Step 3 (Reconciliation Gate):** Verifies exact equality of active item counts, total variant stock units, customer outstanding balances, supplier balances, and historical invoice grand totals between MongoDB and Supabase PostgreSQL before cutover.
   - **Step 4 (Rollback Plan):** Source MongoDB remains untouched (read-only snapshot) during migration; PostgreSQL pre-cutover snapshot allows instant rollback prior to live counter traffic.


---

## 6. Implemented Phase 3 Migration Files (`supabase/migrations/`)

All 10 SQL migration files are implemented, checksum-ledgered via `backend/src/db/migrator.js` (`schema_migrations`), and verified against PostgreSQL:

1. `001a_shop_settings.sql` — Singleton `shop_settings` (`CHECK (id = 1)`)
2. `001b_rbac_and_audit.sql` — `roles`, `users`, `user_sessions`, `manager_approvals`, `audit_logs`
3. `002_units_tax_categories_attributes.sql` — `units`, `tax_slabs`, `categories`, `attribute_definitions`, `category_attributes`
4. `003_products_variants_barcodes.sql` — `products`, `product_variants` (GIN `attributes` + unique `sku` & `barcode`), `variant_barcodes`, `price_history`
5. `004_customers_and_suppliers.sql` — `customer_groups`, `customers` (with `date_of_birth` & `whatsapp_opt_in`), `customer_ledger`, `suppliers`, `supplier_ledger`
6. `005a_sequences_and_purchases.sql` — `invoice_sequences`, `purchases`, `purchase_items`, `purchase_payments`
7. `005b_inventory_movements.sql` — `purchase_returns`, `purchase_return_items`, `stock_adjustments`, `stock_adjustment_items`, `stock_movements`
8. `006a_pos_sales.sql` — `payment_methods`, `sales`
9. `006b_credit_notes.sql` — `sale_items`, `sale_payments`, `credit_notes`, `credit_note_items`
10. `007_expenses_whatsapp_backups.sql` — `expense_categories`, `expenses`, `whatsapp_templates`, `whatsapp_messages`, `birthday_greetings_log`, `backup_snapshots`
11. `008_auth_reset_and_rls.sql` — `password_reset_tokens` (SHA-256 hashed single-use reset tokens), `inventory_staff` default role, and PostgreSQL Row Level Security (`ENABLE ROW LEVEL SECURITY`) across public shop tables
12. `009_catalog_enhancements.sql` — `categories.image_url`, `products.product_type` (`standard`, `variant`, `weighted`, `service`), `product_variants.gst_rate_override`, active product-name uniqueness (`idx_products_name_active_unique`), catalog search indexes, and RLS on lookup/history tables
13. `010_procurement_receiving_and_payments.sql` — Expanded `purchases.status` (`draft`, `ordered`, `partially_received`, `received`, `returned`, `cancelled`), `purchases.other_charges` & `received_total`, `purchase_items.received_qty` (`CHECK received_qty <= quantity`), `purchase_receipts` & `purchase_receipt_items` (`GRN-...` with `idempotency_key`), `purchase_payments.notes`, `stock_adjustments` (`loss`, `return_restock`, `idempotency_key`), and RLS across all procurement/inventory tables
14. `011_pos_refunds_and_rls.sql` — Explicit `credit_note_items.restocked BOOLEAN` confirmation flag (distinguishing restocked good returns from non-restocked/damaged returns), `idx_sales_payment_method` composite index for invoice tender filtering, and `ENABLE ROW LEVEL SECURITY` on `payment_methods` and `credit_note_items`
15. `012_customer_indexes_and_rls.sql` — Partial search/uniqueness-check indexes on `customers` (`idx_customers_email_lower`, `idx_customers_gstin`, `idx_customers_status_created`) and `ENABLE ROW LEVEL SECURITY` on `customer_groups`

