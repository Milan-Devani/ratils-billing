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
