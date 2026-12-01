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
