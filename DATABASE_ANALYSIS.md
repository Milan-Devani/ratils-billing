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
