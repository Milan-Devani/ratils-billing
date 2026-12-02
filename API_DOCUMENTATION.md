# API Documentation — Existing Posnic Surface & Target v1 Contract

## 1. Audit of Existing Posnic REST API (`api/src/routes/`)

Posnic's `api/` currently exposes **958 endpoints across 55 route groups** (mounted at both `/api/*` and `/` in `api/app.js`, with legacy PHP aliases such as `/setting`, `/stocklogs`, `/customercategory`).

### Audited Weaknesses of Existing Route Surface
1. **PHP-Replica Route Sprawl & Inconsistency:** Endpoints mix RESTful paths (`GET /api/items`, `POST /api/variants`) with camelCase RPC verbs (`GET /api/sales/gstOneReportTableJson`, `POST /api/setting/updateGeneralSetting`, `DELETE /api/variants/delete` expecting `{ data: [ids] }`).
2. **Low Schema Coverage:** Per `docs/API.md`, only **104 of 958 endpoints (11%)** have `express-validator` request schemas; 854 lack formal input schemas.
3. **Inconsistent Response Envelopes:** Legacy endpoints return `{ type: 'success' | 'error', message, data }`, newer services return `{ status: true | false, data, message }`, and auth endpoints return `{ status: 'success', token, data: { user } }`.
4. **Restaurant/Cloud Bloat:** Over 40% of route groups serve restaurant floor tables (`easy-table`, `kitchen`, `captain`, `waitercalls`), cloud fleet AI (`ask-posnic`), or private extension registries (`extension-library`), which are unnecessary for single-shop retail POS.

---

## 2. Standardized Target REST API (`/api/v1/*`)

For the new React frontend (and future native Android app), we standardize on a clean, versioned, Zod/Joi-validated **`/api/v1`** REST surface with one consistent JSON envelope:

```json
{
  "success": true,
  "message": "Human-readable status message",
  "data": {},
  "meta": { "page": 1, "limit": 25, "total": 140, "totalPages": 6 }
}
```
Error envelope (never leaking SQL queries, credentials, or stack traces):
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 2 units of Cotton Kurta (L / Navy) are in stock.",
    "details": [{ "field": "items[0].quantity", "variantId": "..." }]
  }
}
```

---

## 3. Complete Module Endpoint Specification (`/api/v1`)

### A. System, Auth & Staff Authorization
- `GET /api/v1/health` — Liveness & PostgreSQL readiness check
- `GET /api/v1/public/shop-info` — Public non-sensitive shop branding metadata for login/landing screens
- `POST /api/v1/auth/login` — Email, username, or mobile + password login (sets `httpOnly` `pos_token` cookie + returns Bearer JWT, resolved 14-category permissions, `last_login_at`, and shop config)
- `POST /api/v1/auth/logout` — Revoke active session in `user_sessions` and clear cookie
- `GET /api/v1/auth/me` — Current user profile, resolved role permissions, session state, and shop config
- `PATCH /api/v1/auth/profile` — Update own staff profile (`full_name`, `email`, `phone`, optional `manager_pin`) with audit logging
- `PATCH /api/v1/auth/password` — Change own password (verifies current password, increments `auth_version`, revokes active sessions)
- `POST /api/v1/auth/forgot-password` — Issue single-use 30-minute reset token (SHA-256 hashed in `password_reset_tokens`; supports offline Owner PIN recovery and anti-enumeration response)
- `POST /api/v1/auth/reset-password` — Validate unused non-expired reset token (`FOR UPDATE`), rotate password, increment `auth_version`, and revoke all active sessions
- `POST /api/v1/auth/verify-manager-pin` — Validate Manager/Owner PIN for restricted POS discount, below-cost override, price edit, cancellation, or return; returns short-lived single-use HMAC `approvalToken`

### B. Products, Categories, Attributes, Variants & Barcodes
- `GET / POST /api/v1/categories` | `PUT /api/v1/categories/:id` | `PATCH /api/v1/categories/:id/status` — Searchable, sortable, paginated categories (`paginate=true`, `page`, `search`, `status`, `sort`) with optional `image_url`, parent hierarchy, default GST rate, and linked variant attributes
- `DELETE /api/v1/categories/:id?reassign_to_category_id=...` — Blocks deletion (`409 CATEGORY_HAS_PRODUCTS`) if products depend on the category unless a valid `reassign_to_category_id` is supplied for atomic reassignment + deletion
- `GET / POST /api/v1/attributes` | `PUT / DELETE /api/v1/attributes/:id` — Configurable vertical & custom attributes (`Size`, `Color`, `Shade`, `Storage`, `Weight`, `Expiry`, etc.)
- `GET /api/v1/products/summary` — Live catalog KPIs (`total_products`, `active_products`, `variant_products`, `total_variants`, `missing_barcode_count`, `low_stock_variants`, `out_of_stock_variants`, `retail_valuation`, and RBAC-gated `cost_valuation`)
- `POST /api/v1/products/generate-sku` — Collision-free retail SKU generator (`skus[]`, `sku`)
- `GET / POST /api/v1/products` | `GET / PUT / PATCH /api/v1/products/:id` (`PATCH /:id/status` — active/inactive/archived; ordinary edits never mutate `stock_qty` and log changes to `price_history`)
- `GET /api/v1/products/import-template` | `POST /api/v1/products/import` | `GET /api/v1/products/export?format=csv|xlsx` — RFC-4180 CSV & Excel bulk export/import with multi-variant grouping, row-level validation, and cost-column stripping for non-financial roles
- `GET /api/v1/variants` | `PUT /api/v1/variants/:id` — Searchable/filterable variant directory (`missing_barcode`, `stock_filter`, `category_id`) and stock-immutable variant editing with optional `gst_rate_override`
- `GET /api/v1/barcodes/lookup?code=...` — Sub-50ms exact barcode/SKU lookup for POS & USB/camera scanners
- `POST /api/v1/barcodes/generate` | `POST /api/v1/barcodes/assign-bulk` — Collision-free Code 128 barcode generation & transactional bulk assignment to missing-barcode variants
- `GET /api/v1/barcodes/preview?code=...&format=svg|png` | `POST /api/v1/barcodes/labels/pdf` — Code 128 preview & single/bulk printable sticker sheet/roll PDF (`A4`, `50×25mm`, `38×25mm`)

### C. POS, Sales, Invoices, Payments & Credit Notes
- `GET /api/v1/payment-methods` — Active shop tender methods (`cash`, `upi`, `card`, `bank_transfer`, `credit`)
- `POST /api/v1/sales/preview` — Server-authoritative calculation preview (line totals, inclusive/exclusive GST, CGST+SGST vs. IGST, round-off, discount cap & min-margin `requires_approval` / `required_approval_action` flags; strips cost fields for non-financial roles) without writing to DB
- `POST /api/v1/sales` — Transactional POS checkout (`idempotency_key`, `SELECT ... FOR UPDATE` variant stock lock, `CARD_CREDENTIALS_FORBIDDEN` PAN/CVV rejection, cash `change_returned`, split tenders, partial/credit `balance_due`, immutable `unit_cost_at_sale`, `stock_movements`, `customer_ledger`, and `SALE_COMPLETED` audit log)
- `GET /api/v1/sales/summary` | `GET /api/v1/sales` | `GET /api/v1/sales/:id` — Live sales KPI summary and paginated invoice history with date, customer, bill-status, payment-status, payment-mode, and search filters
- `POST /api/v1/sales/:id/payments` — Record subsequent settlement against a partially paid / credit invoice (`idempotency_key`, non-cash `OVERPAYMENT_NOT_ALLOWED` guard, cash `change_due`, and customer receivable update)
- `POST /api/v1/sales/:id/cancel` — Void/cancel unreturned invoice (requires Manager/Owner permission or PIN `approval_token`; restores stock & customer ledger inside ACID transaction)
- `POST /api/v1/sales/:id/returns` | `GET /api/v1/credit-notes` | `GET /api/v1/credit-notes/:id` | `GET /api/v1/credit-notes/:id/print` — Partial/full sales return & sequential GST credit note (`EXCEEDS_SOLD_QTY` & `REFUND_EXCEEDS_SALE` guards, explicit `restock_condition` + `restock` boolean confirmation, refund method/reference, and printable A4 Credit Note HTML)
- `GET /api/v1/sales/:id/pdf` | `GET /api/v1/sales/:id/print` | `GET /api/v1/sales/:id/thermal` — Customer-safe A4/A5 GST PDF, browser-printable A4 HTML, and 58mm/80mm thermal receipt HTML (zero cost/profit leakage)

### D. Inventory & Stock Movements
- `GET /api/v1/inventory/summary` — Stock valuation (historical weighted-average cost & retail value), category-wise valuation breakdown, low-stock count, out-of-stock count, expiring batches, and reorder alert list
- `GET /api/v1/inventory/stock` — Paginated current stock by product & variant (`search`, `category_id`, `stock_filter = low|out|healthy`, `sort`)
- `GET /api/v1/inventory/movements` — Paginated immutable `stock_movements` ledger filterable by variant, `movement_type` (`opening`, `purchase`, `purchase_return`, `sale`, `sale_return`, `sale_cancel`, `damage`, `loss`, `expired`, `adjustment`), search, and date range
- `GET / POST /api/v1/inventory/adjustments` — List & record transactional stock adjustments (`recount`, `damage`, `loss`, `expired`, `return_restock`, `manual_add`, `manual_deduct`) with required reason, `idempotency_key`, and negative-stock enforcement

### E. Suppliers, Purchase Orders, Stock Receiving & Supplier Payments
- `GET /api/v1/suppliers/summary` | `GET / POST /api/v1/suppliers` | `GET / PUT /api/v1/suppliers/:id` | `PATCH /api/v1/suppliers/:id/status` — Supplier directory, GSTIN validation, supplied product history (`supplied_products`), purchase history, and chronological account statement (`supplier_ledger`); financial balances stripped for non-financial roles
- `POST /api/v1/suppliers/:id/payments` — Record supplier payment (`idempotency_key`, overpayment guard, FIFO open-bill allocation; requires `suppliers.write` + `financials.read`)
- `GET /api/v1/purchases/summary` | `GET / POST /api/v1/purchases` | `GET /api/v1/purchases/:id` — Create Draft/Ordered Purchase Orders (`receive_now: false` — zero stock/payable impact until received) or Direct Confirmed Purchase Bills (`receive_now: true`), preventing duplicate `supplier_invoice_number` per supplier
- `POST /api/v1/purchases/:id/receive` — Confirm partial or full Goods Receipt Note (`GRN-...`) inside an ACID transaction (`idempotency_key`, remaining-qty guard, weighted-average cost update, `price_history`, `stock_movements`, and supplier payable posting)
- `POST /api/v1/purchases/:id/payments` — Record partial or full payment against a received purchase bill (`idempotency_key`, `OVERPAYMENT_NOT_ALLOWED` guard; requires `purchases.write` + `financials.read`)
- `POST /api/v1/purchases/:id/cancel` | `POST /api/v1/purchases/:id/returns` | `GET /api/v1/purchases/:id/print` — Cancel unreceived POs, issue transactional purchase returns/debit notes, and render printable PO / GRN receipts

### F. Customers, Purchase History, Khata Balances & CSV Import/Export
- `GET /api/v1/customers/summary` — Live customer KPIs (`total_customers`, `active_customers`, `customers_with_dues`, `total_receivables`, `lifetime_revenue`)
- `GET / POST /api/v1/customers` | `GET / PUT /api/v1/customers/:id` | `PATCH /api/v1/customers/:id/status` — Paginated, sortable, filterable customer directory (`search`, `status`, `balance_filter`, `customer_type = retail|business`, `sort`), duplicate phone/email/GSTIN detection (`409 DUPLICATE_CUSTOMER`), optional `email`/`date_of_birth`/`address`/`gstin`/`notes`, and status activation/deactivation (with `409 CUSTOMER_INACTIVE` checkout guard; editing customer details never mutates historical `sales` snapshots)
- `GET /api/v1/customers/:id/history` — Paginated customer purchase history joined directly from `sales`, `sale_items`, and `credit_notes` (`invoice_number`, `sale_date`, `items_summary`, `items[]`, `grand_total`, `paid_amount`, `balance_due`, `returned_total`, `payment_status`, `status`, `credit_notes_count`)
- `POST /api/v1/customers/:id/payments` — Record customer Khata payment (`idempotency_key`, `OVERPAYMENT_NOT_ALLOWED` guard, FIFO open-invoice allocation, `customer_ledger` entry, and audit log)
- `POST /api/v1/customers/:id/adjustments` — Authorized manual customer balance adjustment (`debit` | `credit`, required audit `reason`, `idempotency_key`, `customer_ledger` `adjustment` entry, and `CUSTOMER_BALANCE_ADJUSTED` audit log; restricted to Manager/Owner)
- `GET /api/v1/customers/import-template` | `GET /api/v1/customers/export` | `POST /api/v1/customers/import/preview` | `POST /api/v1/customers/import` — RFC-4180 CSV template & export, non-destructive row-by-row import preview (`valid` / `duplicate` / `invalid`), default strict atomic validation (`400 IMPORT_VALIDATION_FAILED`), and explicit `import_valid_only: true` mode returning structured `rejectedRows[]`
- `GET /api/v1/customers/birthdays` | `POST /api/v1/customers/birthdays/send-today` | `POST /api/v1/whatsapp/send-invoice/:saleId` | `GET /api/v1/whatsapp/logs` | `POST /api/v1/whatsapp/logs/:id/retry` | `GET / POST /api/v1/webhooks/whatsapp` — Reserved messaging endpoints (no marketing or birthday automation UI introduced in Step 7)

### G. Expenses, Dashboard, Reports, Staff & Shop Settings
- `GET / POST /api/v1/expenses` | `PUT / DELETE /api/v1/expenses/:id` | `GET / POST /api/v1/expenses/categories`
- `GET /api/v1/dashboard` — Date-range filtered KPIs (sales, gross profit, net profit, invoice count, AOV, items sold, payment split, receivables/payables, expenses, low-stock alerts, top/slow products)
- `GET /api/v1/reports/:reportType` & `GET /api/v1/reports/:reportType/export?format=pdf|xlsx` — `sales`, `profit`, `product-category`, `purchases`, `suppliers`, `expenses`, `inventory`, `customers`, `discounts`, `payments`, `gst`
- `GET /api/v1/roles/schema` — Canonical 14 retail permission categories & granular action definitions
- `GET / POST /api/v1/roles` | `PUT / DELETE /api/v1/roles/:id` — List default (`Owner / Admin`, `Manager`, `Cashier / Sales Staff`, `Inventory Staff`) & custom roles with assigned staff counts; create/update/delete custom roles and update configurable role permissions (Owner-only; `Owner` role is immutable)
- `GET / POST /api/v1/staff` | `GET / PUT /api/v1/staff/:id` — Filterable staff directory (`search`, `role_id`, `status`), individual staff profile (`active_sessions` + `recent_activity`), create/edit staff accounts with privilege-escalation guards
- `PATCH /api/v1/staff/:id/status` — Activate/deactivate staff account (prevents self-deactivation & last-owner lockout; immediately revokes active sessions)
- `POST /api/v1/staff/:id/reset-password` — Securely set temporary password and/or issue a single-use 30-minute reset link while revoking active sessions
- `GET /api/v1/audit-logs` — Paginated, searchable security & operational audit trail (`entityType`, `action`, `search`)
- `GET / PUT /api/v1/settings` | `POST /api/v1/settings/logo` | `GET / PUT /api/v1/settings/whatsapp`
- `POST /api/v1/backups/export` | `POST /api/v1/backups/restore` | `GET /api/v1/backups` — Owner-only PostgreSQL logical backup & transactional restore

---

## 4. Backend-Enforced Role Matrix (Default Seeded Roles + Custom Roles)

| Capability / Permission Category | Owner / Admin (`owner`) | Manager (`manager`) | Cashier (`sales_staff`) | Inventory Staff (`inventory_staff`) |
|---|---|---|---|---|
| Dashboard Access (`dashboard`) | Full (Immutable) | Permitted | Blocked | Blocked (Configurable) |
| POS Billing & Invoices (`pos`, `sales`) | Full | Full + Returns/Cancel | Sell, Print & Collect Balance | Blocked |
| Discounts & Price Overrides (`pos.*`) | Full + PIN Approver | Price/Below-Cost + PIN Approver | Blocked without Manager PIN | Blocked |
| Products, Categories & Variants (`products`, `categories`) | Full | Read / Write / Archive | Read-Only (Sellable Price Only) | Read / Write |
| Barcode Management (`barcodes`) | Full | Read / Generate / Print | Lookup & Print Labels | Read / Generate / Print |
| Inventory & Purchases (`inventory`, `purchases`, `suppliers`) | Full | Full | Blocked | Full |
| Customers & WhatsApp Bills (`customers`, `whatsapp.send`) | Full | Full | Permitted | Blocked |
| **Purchase Cost & Profit Reports (`reports`, `financials`)** | **Visible** | **Configurable (Default Visible)** | **Strictly Stripped on Backend** | **Strictly Stripped on Backend** |
| Expenses (`expenses`) | Full | Read / Write | Blocked | Blocked |
| Staff, Roles, Shop Settings & Backups (`staff`, `settings`, `backups`) | Full | Settings Read-Only | Blocked | Blocked |


---

## 5. Implemented Route Modules (`backend/src/routes/`)

All `/api/v1` endpoints above are implemented and mounted in `backend/src/app.js`:
- `backend/src/routes/auth.routes.js` — Login (`httpOnly` cookie + Bearer JWT), logout, `/me`, password rotation, Manager PIN verification (`approvalToken`)
- `backend/src/routes/catalog.routes.js` — Categories, configurable vertical/custom attributes, products & multi-attribute variants, Excel import/export, barcode lookup, Code 128 generation, single/bulk barcode sticker PDF
- `backend/src/routes/pos-sales.routes.js` — POS preview, transactional sale checkout (`idempotency_key`), invoice list/detail, balance payments, cancellation, credit notes/returns, customer-safe A4 GST PDF & 58mm/80mm thermal receipts, WhatsApp send
- `backend/src/routes/operations.routes.js` — Inventory summary & movement ledger, stock adjustments, suppliers & payables, purchases & returns, customers, customer groups, upcoming/today's birthdays & birthday dispatch
- `backend/src/routes/reports-expenses.routes.js` — Expenses & categories, date-filtered Dashboard, all 11 Reports + server PDF, Excel, and GSTR-1 JSON exports
- `backend/src/routes/admin-settings.routes.js` — Meta WhatsApp Cloud API status/logs/retry/templates/webhooks, staff & roles CRUD, audit logs, shop settings, file uploads, and Owner-only checksummed PostgreSQL backup/restore

