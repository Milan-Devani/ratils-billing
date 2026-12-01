# Missing Features & Required Enhancements

Based on the source-code audit of `api/` against Sections 3, 7, 9, and 11–16 of the Master Prompt, the following features are either **absent** in Posnic or require clean ground-up implementation on the new React + Express + Supabase PostgreSQL stack.

---

## 1. New Frontend & Relational Database Foundation

1. **Brand-New React Web Application (`web/`):**
   - Built with **React + Vite + JavaScript + React Router + Redux Toolkit + Tailwind CSS + shadcn/ui patterns + React Hook Form + Zod + Recharts + Lucide React + centralized API client**.
   - First-class responsiveness across desktop monitors, laptops, Android tablets, and Android phones for shopkeepers operating without a PC.
   - Public product homepage featuring an original design system, 1 React Bits animated hero text component, 1 subtle React Bits background component, a GSAP + ScrollTrigger hero scroll animation (`prefers-reduced-motion` compliant), and subtle route transitions (≤160ms, disabled inside active POS barcode flows).
2. **Supabase PostgreSQL Relational Schema & ACID Transactions:**
   - Normalized relational schema with foreign keys, `CHECK` constraints, `NUMERIC(12,2)` / `NUMERIC(12,3)` columns, partial unique indexes, and safe SQL migrations.
   - Single-shop isolation per deployment (`1 deployment = 1 shop + 1 Supabase PostgreSQL database`; API versioned under `/api/v1` so a future native Android app can connect without backend rewrites).

---

## 2. Product, Category, Attribute & Variant System

1. **True Parent-Product → Multi-Attribute Variant Model (`products` + `product_variants`):**
   - Separate parent product metadata (name, category, brand, HSN code, GST rate, tax inclusive/exclusive, unit, archive flag) from sellable `product_variants` (`id`, `sku`, `barcode`, `attributes JSONB`, `purchase_price`, `mrp`, `selling_price`, `stock_qty`, `low_stock_threshold`, `batch_no`, `expiry_date`).
   - Prevent deletion of any product/variant referenced by historical transactions (`ON DELETE RESTRICT` + `status = 'archived'`).
2. **Industry-Specific & Custom Shopkeeper Attributes:**
   - Category-linked attribute definitions + custom attribute builder supporting:
     - **Clothing:** Size, Color, Fit/Fabric
     - **Footwear:** Size (India/UK/EU), Material, Color
     - **Electronics & Mobile Accessories:** RAM/Storage, Compatible Model, Color, Warranty
     - **Grocery & General Store:** Weight/Volume, Pack Type, Batch, Mfg & Expiry Date
     - **Cosmetics & Jewellery:** Shade, Volume/Grammage, Purity/Finish
   - Variant matrix generator in Product Add/Edit for rapid multi-variant SKU creation, bulk actions, and CSV/Excel import/export.
3. **Code 128 Barcode Generation, Scanning & Label Printing:**
   - Server/client **Code 128** barcode generation with automatic uniqueness verification.
   - Live barcode label preview and **Single & Bulk Label Printing** (38×25mm, 50×25mm thermal rolls, A4 40/65-up sheets) with shop name, variant attributes, MRP, selling price, and scannable Code 128 bars.
   - **Camera Barcode Scanning** (Android mobile/tablet browsers via `BarcodeDetector` + HTML5 fallback) and **USB/Bluetooth HID keyboard-wedge scanner** listener with manual search fallback.

---

## 3. POS, Billing, Pricing Rules & Returns

1. **Backend-Enforced Minimum Margin & Below-Cost Rules:**
   - Configurable `min_margin_percent` and `below_cost_policy` (`block` | `manager_pin` | `warn`) validated on the server before committing any sale or discount.
2. **Manager PIN Approval & Price-Adjustment Audit Trail:**
   - Restricted discounts, manual unit-price overrides, invoice cancellations, and returns require server-verified Manager PIN elevation (`approval_token`) and write immutable before/after entries to `audit_logs`.
3. **Multi-Tender, Cash Change & Partial Payment Engine:**
   - Cash, UPI, Card, Credit, and shop-configurable payment methods; split-payment support; real-time cash tendered → change calculation; partial payments posted atomically to `customer_ledger`.
4. **Standalone Credit Notes, Cancellations & Returns:**
   - Dedicated `credit_notes` and `credit_note_items` tables with sequential numbering, max-returnable-quantity enforcement, restock vs. damaged-stock disposition, historical COGS reversal, and accurate filing-period GST adjustment.
5. **Customer-Safe PDF Invoices & Thermal Receipts:**
   - Branded A4/A5 GST Tax Invoice PDFs + 58mm/80mm thermal print templates with shop logo, GSTIN, HSN summary, CGST/SGST/IGST breakdown, and configurable footer—strictly excluding purchase cost and profit margins.

---

## 4. Dashboard, Historical Profit & Reporting

1. **Historical Cost Profit Accounting:**
   - Every `sale_items` row snapshots `unit_cost_at_sale` from the variant's authoritative server-side weighted-average cost at sale time (never recomputed from current purchase price).
   - Net Profit = $(\text{Ex-Tax Net Sales} - \text{Ex-Tax Returns}) - (\text{Historical COGS Sold} - \text{Historical COGS Restocked}) - \text{Recorded Expenses}$.
2. **Unified Date-Filtered Dashboard & 11 Exportable Reports:**
   - Filters: `Today`, `Yesterday`, `Last 7 days`, `This month`, `Last month`, `This year`, and `Custom date range` with period comparison deltas.
   - Reports: Sales Summary, Gross & Net Profit, Product/Category Profit, Top-Selling & Slow-Moving Items, Discount Impact, Inventory Valuation, Customer Balances, Purchases & Supplier Payables, Expense Summary, Payment Mode Breakdown, and GST Reports (GSTR-1, GSTR-3B summary, HSN summary, ITC).
   - Server-generated **PDF** and **Excel (`.xlsx`)** exports for all reports.

---

## 5. Customer Birthdays & Meta WhatsApp Cloud API

1. **Birthday Records & Automated Greeting Workflow:**
   - `date_of_birth` and `whatsapp_opt_in` consent tracking on `customers`.
   - Upcoming-birthdays view + idempotent daily scheduler sending approved Meta WhatsApp birthday templates (`UNIQUE(customer_id, greeting_year)`).
2. **Official Meta WhatsApp Cloud API Integration:**
   - Backend-only Graph API integration for Invoice PDF delivery, transaction notifications, and birthday messages using approved templates.
   - Delivery/read webhook status updates, message logs, manual retry with duplicate prevention, and honest **Unconfigured** state with setup guide when credentials are missing. WhatsApp errors never roll back or block a completed sale.

---

## 6. Staff Roles, Security, Settings & Backup/Restore

1. **Strict Backend RBAC (`Owner`, `Manager`, `Sales Staff`):**
   - Route-level authorization + response serializer hiding purchase costs, supplier bills, profit metrics, staff management, and sensitive settings from `Sales Staff`.
2. **Complete Shop Settings & PostgreSQL Backup/Restore:**
   - Shop profile, logo upload, GSTIN, state, currency (`INR`), timezone (`Asia/Kolkata`), tax slabs, invoice series & template, barcode sticker layout, discount/margin thresholds, staff & PINs, WhatsApp Cloud API config, and checksummed PostgreSQL logical backup download + transactional restore.

