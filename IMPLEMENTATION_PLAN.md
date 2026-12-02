# Master Implementation Plan — Retail POS Web Application

This plan sequences all seven required phases so that **database schema, financial math, inventory ledgers, and RBAC security are proven and tested before dependent UI screens are built on top of them.**

---

## Architectural Blueprint

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser Clients (Responsive)                        │
│  Desktop / Laptop Counter   │   Android Tablet   │   Android Mobile Phone  │
│  USB/BT HID Scanner + Print │   Touch POS + Cam  │   Owner Dash + Mobile   │
├────────────────────────────────────────────────────────────────────────────┤
│  web/ — New React 19 + Vite + JS + Redux Toolkit + Tailwind + shadcn/ui    │
│  React Router • RHF + Zod • Recharts • Lucide • GSAP + React Bits (Hero)   │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ HTTPS JSON + HttpOnly Session/JWT + CSRF
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  api/ — Adapted Node.js + Express 5 Backend (/api/v1)                      │
│  • Auth & Fail-Closed RBAC Middleware (Owner / Manager / Sales Staff)      │
│  • Reused Pure Domain Logic: tax-engine, pricing-authority, tax-netting    │
│  • New Retail Services: Variant Matrix, Code128, Min-Margin, Credit Notes, │
│    Historical COGS, Meta WhatsApp Cloud API, Birthday Scheduler, Backups   │
│  • PostgreSQL Transaction Layer (pg Pool + BEGIN / FOR UPDATE / COMMIT)    │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ TLS Connection Pool (Backend-Only!)
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Supabase PostgreSQL (Dedicated Isolated Database Per Customer Shop)       │
│  26 Normalized Tables • FK/CHECK/UNIQUE Constraints • Migrations & Seeds   │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## Phase-by-Phase Execution Order

### Phase 1 — Repository Audit (Completed in This Deliverable)
- Audited full Posnic codebase, Electron separation, dual MongoDB drivers, 958 routes, GST gaps, RBAC gaps, licensing, and external skills/tools.
- Delivered `PROJECT_AUDIT.md`, `EXISTING_FEATURES.md`, `MISSING_FEATURES.md`, `DATABASE_ANALYSIS.md`, `API_DOCUMENTATION.md`, `IMPLEMENTATION_PLAN.md`, `TECHNICAL_RISKS.md`, `LICENSE_REVIEW.md`.

### Phase 2 — Design Exploration & Approval Gate (Current Gate)
- Applied Taste principles to propose **three distinct retail UI/UX directions** (detailed in the Phase 2 proposal) and recommended **Direction 1 ("Bazaar Ledger" — Crisp Warm-Neutral Utility)**.
- Requesting optional reference website URL for `design-extract` (if desired) and user confirmation on design direction + Supabase credentials before starting Phase 3.

### Phase 3 — Database Migration & Backend Foundation
1. **PostgreSQL Schema & Safe Migration Runner (`api/src/pg/migrations/`):**
   - Write idempotent, checksum-tracked SQL migrations (`001_shop_and_auth.sql` through `008_whatsapp_and_audit.sql`) creating all 26 relational tables, indexes, sequences, and constraints.
   - Build optional MongoDB → PostgreSQL data migration & reconciliation script (`api/scripts/migrate-mongo-to-postgres.js`) with row-count, stock-sum, customer-balance, and invoice-total verification + rollback support.
2. **Core Backend Adaptation & Security Hardening:**
   - Replace MongoDB bootstrap with PostgreSQL pool (`pg`), session store, and `withTransaction` helper while preserving Posnic's pure domain engines (`tax-engine.js`, `tax-netting.js`, `gtin.js`, `currency.js`).
   - Implement centralized fail-closed RBAC (`Owner`, `Manager`, `Sales Staff`), Manager PIN verification tokens, and response-level financial field redaction (`cost_price`, `profit` hidden from `Sales Staff`).
3. **Backend API & Financial/Inventory Verification:**
   - Implement and unit/integration-test `/api/v1` endpoints for Auth, Settings, Categories/Attributes, Products/Variants/Barcodes, Suppliers/Purchases, POS Sales/Credit Notes, Inventory Movements, Customers/WhatsApp/Birthdays, Expenses, Dashboard/Reports, and Backup/Restore.
   - **Gate:** Do not advance to Phase 5 UI until concurrent stock deduction, historical COGS, GST splits, partial payments, and return reversals pass automated backend tests.

### Phase 4 — New Frontend Foundation (`web/`) (Completed & Verified)
- **Design Exploration & Selection (`DESIGN_SYSTEM.md`):**
  - Evaluated 3 Taste-driven retail UI directions (*"Bazaar Ledger"*, *"Counterline Industrial"*, *"Studio Merchant"*), compared daily counter ergonomics, and implemented **Direction 1 — "Bazaar Ledger"** under the independent brand **VyaparDesk** (0% Posnic frontend or trademark reuse).
  - Skipped `design-extract` cleanly because no reference website URL was provided (`[PASTE REFERENCE WEBSITE URL HERE]`).
- **Frontend Architecture (`web/`):**
  - Built from scratch using **React 19 + Vite 6 + JavaScript + Tailwind CSS v4 + Redux Toolkit + React Router v7 + React Hook Form + Zod + Recharts + Lucide React + GSAP (`gsap`, `@gsap/react`) + Axios API client** (`withCredentials: true`, 401 session cleanup, normalized error messages, duplicate-submit locks, and vendor chunk splitting).
- **Reusable Design System (`web/src/components/ui/`):**
  - Implemented `Button`, `Input`, `Select`, `Textarea`, `FormField`, `Badge`, `Card`, `StatCard`, `DataTable` (search, sort, pagination, skeleton rows, empty CTA, non-destructive error retry), `Modal`, `ConfirmDialog`, `Drawer`, `Skeleton`, `PageLoader`, `EmptyState`, `ErrorState`, `ToastViewport`, `CommandPalette` (`Ctrl+K`), and `ManagerPinModal` (wired to `POST /api/v1/auth/verify-manager-pin`).
- **Pages, Navigation & Motion:**
  - **Public Homepage (`/`):** Built with 1 React Bits animated hero headline (`SplitHeroText`), 1 subtle React Bits background (`SubtleLedgerDotGrid`), and GSAP `ScrollTrigger` hero showcase animation wrapped in `gsap.matchMedia()` for `prefers-reduced-motion` compliance.
  - **Authentication (`/login`):** React Hook Form + Zod validation wired to `POST /api/v1/auth/login`, preserving entered values on failure and routing roles to their permitted home workspace.
  - **Responsive Shell (`/app/*`):** Collapsible `260px`/`72px` desktop sidebar, top header with `Ctrl+K` quick jump and `+ New Sale` CTA, and Android mobile bottom thumb bar + full navigation drawer strictly filtered by `user.permissions`.
  - **Live Retail Dashboard (`/app/dashboard`):** Connected to real `GET /api/v1/dashboard` and `GET /api/v1/customers/birthdays` with all 7 date filters (`Today`, `Yesterday`, `Last 7 days`, `This month`, `Last month`, `This year`, `Custom range`), 6-horizon sales strip, historical-cost Gross/Net Profit KPIs, Recharts trend & tender charts, top/slow SKU tables, and stock/birthday alerts.
  - **Impeccable Review & Playwright Verification:** Completed live screenshot critique, applied 6 UI/accessibility/RBAC polish fixes, and verified **5/5 Playwright E2E scenarios** across Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844` & `320px`) with screenshots saved in `docs/screenshots/phase4/`.

### Phase 5 — Core Retail Operations
- **Categories, Configurable Attributes & Products/Variants:** Category CRUD, vertical attribute templates (Clothing, Footwear, Electronics, Grocery, Cosmetics + custom shop attributes), Variant Matrix builder, archive protection, CSV/Excel import/export, duplicate SKU/barcode validation.
- **Barcodes & Label Printing:** Code 128 generation, SVG preview, single & bulk sticker PDF/print layouts, USB/Bluetooth HID keyboard-wedge burst scanner + Android camera barcode scanner.
- **POS & Invoices:** Fast scan-first POS, variant picker, line/invoice fixed & % discounts, GST calculation, inline customer add/select, Cash/UPI/Card/split/partial payments, change calculator, min-margin & Manager PIN modal, A4 GST PDF + 58mm/80mm thermal receipts, cancellations, credit notes, and returns.
- **Inventory, Suppliers & Purchases:** Variant stock ledger, manual/damaged stock adjustments, low-stock alerts, supplier CRUD & payables, purchase bills updating stock & weighted-average historical cost, purchase returns.
- **Customers:** Customer directory, purchase history, outstanding balance collection, birthday capture, consent flags.

### Phase 6 — Business Management, Messaging & Settings
- **Dashboard & 11 Reports:** Real backend SQL metrics responding to all 7 date presets (`Today` through `Custom range`), historical COGS gross/net profit, Recharts visualizations, server PDF & Excel exports.
- **Expenses:** Expense categories, expense CRUD with receipt upload, direct integration into Net Profit.
- **WhatsApp Cloud API & Birthday Automation:** Template configuration, invoice PDF send, delivery logs, retry, daily birthday automation, honest unconfigured setup state.
- **Staff, Permissions, Audit Logs & Settings:** Owner/Manager/Sales Staff management, Manager PIN setup, immutable audit log viewer, full shop/GST/invoice/barcode/margin settings, and PostgreSQL backup/restore.

### Phase 7 — Comprehensive Playwright QA, Polish & Deployment Readiness
- Run Playwright end-to-end tests across **all 13 navigation modules + homepage + login** on Desktop (`1440×900`), Tablet (`768×1024`), and Android Mobile (`390×844`).
- Test all CRUD flows, duplicate SKU/barcode rejection, POS math, partial payments, concurrent stock deduction, negative-stock protection, RBAC restrictions, financial field masking, loading/empty/error states, and form input preservation on failure.
- Capture screenshots, log every discovered bug with severity + reproduction steps + fix + retest verification, and produce complete setup, `.env.example`, migration, backup/restore, and single-shop deployment documentation.


---

## Phase Completion Tracker

- **Phase 1 — Repository Audit:** Completed (`PROJECT_AUDIT.md`, `EXISTING_FEATURES.md`, `MISSING_FEATURES.md`, `DATABASE_ANALYSIS.md`, `API_DOCUMENTATION.md`, `IMPLEMENTATION_PLAN.md`, `TECHNICAL_RISKS.md`, `LICENSE_REVIEW.md`).
- **Phase 2 — Design Directions:** Completed (Direction 1 *"Bazaar Ledger"* recommended).
- **Phase 3 — Database Migration & Backend Foundation:** **Completed & Verified** (`supabase/migrations/001a` through `007`, `backend/src/*`, `backend/scripts/migrate-mongo-to-supabase.js`, 12/12 automated PostgreSQL domain, transactional, RBAC, POS, GST, WhatsApp, and backup/restore tests passing).
- **Phase 4 — New Frontend Foundation (`web/`):** **Completed & Verified** (`DESIGN_SYSTEM.md`, `web/src/*`, `web/e2e/phase4-foundation.spec.js`, `docs/screenshots/phase4/01`–`09`, Vite production build + 5/5 Playwright Chromium tests passing across Desktop, Tablet, and Mobile).
- **Step 3 — Authentication, Staff Accounts & Configurable RBAC:** **Completed & Verified** (`supabase/migrations/008_auth_reset_and_rls.sql`, `backend/src/config/permission-categories.js`, `backend/src/services/{password-reset,roles,auth,staff}.service.js`, `web/src/pages/{ForgotPasswordPage,ResetPasswordPage}.jsx`, `web/src/pages/staff/*`, `web/src/components/auth/MyAccountModal.jsx`, `backend/tests/05-auth-staff-roles-rbac.test.js`, `web/e2e/step3-auth-staff-rbac.spec.js`, `docs/screenshots/step3/01`–`10` — 14/14 backend tests + 9/9 Playwright E2E browser tests passing).
- **Step 4 — Product, Category, Variant & Barcode Management:** **Completed & Verified** (`supabase/migrations/009_catalog_enhancements.sql`, `backend/src/services/{categories,variants,products,products-io,barcodes}.service.js`, `web/src/components/catalog/{ImageUploader,BarcodeScannerModal}.jsx`, `web/src/pages/catalog/*`, `backend/tests/06-step4-catalog-variants-barcodes-csv.test.js`, `web/e2e/step4-products-categories-barcodes.spec.js`, `docs/screenshots/step4/01`–`09`).
- **Step 5 — Suppliers, Purchases, Stock Receiving & Inventory Management:** **Completed & Verified** (`supabase/migrations/010_procurement_receiving_and_payments.sql`, `backend/src/services/{suppliers,purchases,purchase-receiving,inventory}.service.js`, `web/src/pages/procurement/*`, `backend/tests/07-step5-suppliers-purchases-receiving-inventory.test.js`, `web/e2e/step5-suppliers-purchases-inventory.spec.js`, `docs/screenshots/step5/01`–`08`).
- **Step 6 — POS Billing, Payments, Invoices, Sales History & Returns:** **Completed & Verified** (`supabase/migrations/011_pos_refunds_and_rls.sql`, `backend/src/services/{sales-calculator,sales,credit-notes,invoice-document}.service.js`, `backend/src/routes/pos-sales.routes.js`, `web/src/pages/pos/{PosCheckoutPage,PosTenderPanel,PosSharedModals,SalesInvoicesPage,SalesReturnAndActionModals}.jsx`, `backend/tests/08-step6-pos-payments-invoices-returns-concurrency.test.js`, `web/e2e/step6-pos-billing-invoices-returns.spec.js`, `docs/screenshots/step6/01`–`07`).
- **Step 7 — Customer Management, Purchase History, Khata Balances & CSV Import/Export:** **Completed & Verified** (`supabase/migrations/012_customer_indexes_and_rls.sql`, `backend/src/services/{customers,customers-io,sales}.service.js`, `backend/src/routes/operations.routes.js`, `web/src/pages/customers/{CustomersPage,CustomerModals,CustomerDetailDrawer,CustomerCsvModal}.jsx`, `web/src/pages/pos/{PosCheckoutPage,PosSharedModals}.jsx`, `backend/tests/09-step7-customers-history-csv-rbac.test.js`, `web/e2e/step7-customers-purchase-history.spec.js`, `docs/screenshots/step7/01`–`07`).
- **Step 8+ — Expenses, Advanced Business & GST Reports/Exports, WhatsApp Cloud API & Shop Settings UI:** Next phases.
- **Phase 6 — Business Management UI:** Pending.
- **Phase 7 — Playwright QA & Deployment Readiness:** Pending.

