# Existing Posnic Features Audit

This document records the **code-verified working status** of each Posnic capability in `api/src/` (verified against source code, not README claims), identifying reusable pure business logic vs. database code that must be migrated or fixed.

---

## 1. Capability Overview Matrix

| Capability | Current Backend Status | Reusable Business Logic | Must Rewrite / Fix for PostgreSQL & Retail Spec |
|---|---|---|---|
| **POS / Sales** | Functional; non-transactional writes | `tax-engine.js`, `pricing-authority.js`, `sale-header.js`, `sale-charges.js`, idempotency hashing | Wrap sale + lines + payments + stock + ledger in 1 PostgreSQL ACID transaction; snapshot server cost strictly; add min-margin & below-cost rules |
| **Products** | Functional (`items` collection) | `gtin.js`, `selling-units.js`, image validation (`item.service.js`), import row validation | Separate restaurant fields from clean `products` + `product_variants` tables; block delete when referenced by transactions (`archived` status) |
| **Categories** | Functional (`categories`) | Category discount validation, name normalization | Migrate `category.repository.js` to SQL; link categories to configurable attribute definitions |
| **Variants** | Partial / Flat single-axis | Variant field deduplication (`variants.helper.js`) | Replace flat 1-axis `variant_axis`/`variant_value` with multi-attribute `product_variants` (SKU, barcode, cost, MRP, selling price, stock, JSONB attributes) |
| **Barcodes** | Partial (lookup & conflict check) | `item-barcodes.js` normalization, `gtin.js` GTIN-8/12/13/14 check-digit math | Add PostgreSQL `UNIQUE` constraints on `barcode` & `sku`; add Code 128 generation, single/bulk label printing, camera & HID scanner UX |
| **Inventory** | Partial (`stocklogs`, `spoilage`, `inventory_counts`) | Spoilage reason workflow, count-sheet variance math | Fix string-typed balances in `stocklogs`; track at **variant** level inside DB transactions; add historical stock valuation & low-stock alerts |
| **Purchases** | Buggy dual-write (`receivings` + `purchase_orders`) | PO-to-receiving bridge concepts, attachment validation | Fix `Item.quantity` vs `Item.available_quantity` mismatch; transactional stock + weighted-average cost updates, supplier invoice uniqueness, returns |
| **Suppliers** | Functional with schema friction | GSTIN format check, supplier balance summary | Make `gst_number` optional for unregistered local suppliers; build transactional supplier payable ledger |
| **Customers** | Functional (core + credit + loyalty) | GSTIN & phone validation, inline POS customer creation (`sale-customer.js`), opt-in helper | Add `date_of_birth` for birthdays; replace `transaction` collection aggregations with relational `customer_ledger` table |
| **GST / Tax** | Mixed (strong line engine, buggy return reports) | `tax-engine.js`, `tax-netting.js` (IGST/CGST/SGST statutory netting), `gstStateCode`, GSTR-1 B2B JSON builder | Fix GSTR-1 duplicate-line loss, credit-note filing month bug, B2CS/HSN summary bugs; normalize `credit_notes` table |
| **Expenses** | Functional (`expenses` + attachments) | Expense import parsing, attachment MIME/size checks | Migrate `ExpenseModel` native Mongo queries to `expenses` + `expense_categories` SQL tables; include in Net Profit |
| **Reports** | Partial (heavy Mongo `$facet` pipelines) | `tax-netting.js`, profit-margin concepts | Rewrite 30+ Mongo aggregation pipelines into indexed SQL queries; guarantee historical COGS; add server PDF & Excel exports |
| **Staff / RBAC** | Partial (roles + PIN exist, enforcement gaps) | `roles.constants.js`, `access-resolver.js`, `authorization.service.js` (Manager PIN check) | Enforce fail-closed RBAC middleware on **every** route; strip cost/profit fields for `sales_staff`; log overrides in `audit_logs` |

---

## 2. Detailed Module-by-Module Verification

### POS / Sales (`sale.service.js`, `sale.repository.js`, `sale.model.js`)
- **Works:** Line tax engine (`computeLineTax` covering inclusive/exclusive GST + fixed/percent discounts), header discounts (`sale-header.js`), authoritative price validation (`pricing-authority.js`), split tenders (`multi_payment`), partial/credit sales, sequential bill numbering, and `idempotencyKey` deduplication.
- **Broken / Missing:**
  1. **Non-transactional writes:** Stock deduction, sale insert, `stocklogs` loop, and customer credit ledger run sequentially without a DB transaction.
  2. **Client-supplied cost vulnerability:** `sale.service.js:609` trusts `item.company_price_total` from the client payload when `unitConversion.factor === 1`, allowing historical COGS manipulation or drift.
  3. **Missing POS margin guards:** No minimum-margin check or below-cost warning/approval during POS checkout.
  4. **Mutated return arrays:** `returnSalesOrder` mutates `sales.items_return[]` instead of issuing standalone `credit_notes`.
- **Tests Required:** ACID rollback on error, concurrent sale of final unit in stock, server-enforced `unit_cost_at_sale`, Manager PIN discount override, and partial/full return reversal.

### Products, Categories, Variants & Barcodes (`item.model.js`, `category.model.js`, `variant.model.js`, `item-barcodes.js`)
- **Works:** Basic item & category CRUD, HSN code, GTIN-14 validation (`gtin.js`), image upload size/MIME validation, CSV import pre-validation, and in-process barcode conflict check (`withWriteLock`).
- **Broken / Missing:**
  1. Variants are flat 1-axis items (`variant_axis`, `variant_value`), incapable of multi-attribute retail matrices (`Size + Color`, `Storage + Color`, `Weight + Expiry`, `Shade + Volume`).
  2. No database `UNIQUE` constraint on SKU or barcode; no Code 128 generator; no single/bulk barcode label PDF/print engine; hard-deletes rely on `recycle_bin` instead of relational archive protection.
- **Tests Required:** Multi-attribute variant CRUD, duplicate SKU/barcode rejection at DB level, archive enforcement for transacted items, Code 128 generation, and label PDF output.
- **Step 4 Implemented Resolution (`backend/` + `web/src/pages/catalog/`):** Completed normalized `categories`, `attribute_definitions`, `products` (`product_type`: simple vs. multi-variant without forcing variants), `product_variants` (unique `sku` & `barcode`, `gst_rate_override`, stock immutability on ordinary edits), `price_history`, collision-free SKU & Code 128 bulk generation, USB keyboard-wedge + camera barcode scanning, RFC-4180 CSV/Excel import-export, and printable sticker sheet/roll PDFs.

### Inventory, Purchases & Suppliers (`stock-log.model.js`, `spoilage.js`, `receiving.model.js`, `receiving.service.js`, `supplier.model.js`)
- **Works:** Movement logging (`stocklogs`), spoilage/damage entries (`spoilage.js`), supplier CRUD, purchase attachments.
- **Broken / Missing:**
  1. `StockLogModel` stores `opening_balance`, `closing_balance`, and `item_quantity` as `String`.
  2. **Purchase stock split-brain bug:** `receiving.model.js:246` post-save hook increments `Item.quantity`, while `receiving.service.js:266` updates `Item.available_quantity`!
  3. `receiving.model.js:248` overwrites `cost_price` directly instead of maintaining weighted-average cost and purchase cost history.
  4. `supplier.model.js:39` requires `gst_number` (`required: true`), blocking unregistered local wholesalers.
- **Tests Required:** Purchase receipt atomically increments variant stock, updates weighted-average cost, logs stock movement, updates supplier payable balance, and handles purchase returns.

### Customers, Birthdays & WhatsApp (`customer.model.js`, `whatsapp-providers.js`, `messaging.service.js`, `campaign.service.js`)
- **Works:** Customer CRUD, GSTIN regex, credit ledger, inline POS customer creation, Meta WhatsApp Cloud API HTTP builder (`whatsapp-providers.js`), secret masking, and channel opt-in check.
- **Broken / Missing:**
  1. **Zero birthday support:** No `date_of_birth` on `CustomerModel` and no birthday greeting scheduler (`docs/WHATSAPP_MESSAGE_CENTRE.md` confirms unavailability).
  2. No invoice PDF delivery over Meta Cloud API, no webhook delivery/read status tracking, and legacy `whatsapp-web.js` Puppeteer dependency remains coupled.
- **Tests Required:** Non-blocking WhatsApp failure during POS sale, unconfigured credential state honesty, consent check, duplicate send prevention, and annual birthday automation.

### GST, Expenses, Reports, Staff & Settings (`INDIA_GST_RETURNS_GAPS.md`, `expense.model.js`, `dashboard.model.js`, `roles.constants.js`)
- **Works:** `tax-netting.js` (IGST → CGST → SGST statutory netting), GSTR-1 B2B JSON export, expense CRUD, role presets, Manager PIN check.
- **Broken / Missing:** GSTR-1 screen loses duplicate rate/total rows; credit notes file in the *original sale's* month and omit B2C returns; HSN summary groups by item name; `canPos()` fails open; financial costs leak in API responses to cashiers; full DB backup/restore was Electron-only (`src/backup-manager.js`) and must be implemented for PostgreSQL on the backend.

