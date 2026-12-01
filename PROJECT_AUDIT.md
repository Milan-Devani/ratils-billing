# Project Audit — Retail POS Web Application Foundation

**Audit Date:** December 1, 2026  
**Workspace:** `e:\New folder\Ratail-bills`  
**Upstream Reference:** `https://github.com/Posnic/POS` (`HEAD` at `09f5a63e`, `v1.9.3-beta.1109` on `develop`)  
**Runtime Verified:** Node.js `v24.13.0`, npm `11.17.0` (`win32`)

---

## 1. Executive Summary

Posnic is an offline-first POS originally ported from a legacy PHP/MongoDB application (`PosnicPro`) into an Electron desktop shell bundling MongoDB Community Server, a Gulp/jQuery multi-page frontend, and an Express 5 REST backend (`api/`, named `Api_v2_express` v1.9.2).

Source-code inspection confirms three architectural realities:

1. **Clean Backend Separation from Electron:** `api/` (`api/server.js` and `api/app.js`) is already a standalone Node.js + Express 5.3 HTTP server. Inside `api/src/`, there is only one runtime check for Electron (`process.versions.electron` in `api/src/services/whatsapp.service.js:15`) and one guarded loopback print helper (`api/app.js:893`). The backend separates cleanly from Electron, `serialport`, and Windows spooler modules.
2. **Dual MongoDB Data Layer:** Because `api/` evolved as a 1:1 PHP replica, it mixes two concurrent MongoDB access layers:
   - **Mongoose 9.9.5 schemas** registered via `api/src/db/model-registry.js` (`Item`, `Sale`, `Variant`, `Category`, `Supplier`, `Receiving`, `User`, `Inventory`, `ActivityLog`, etc.).
   - **Native `mongodb` 7.7.0 driver calls** via `BaseModel` (`api/src/models/base.model.js`) and `req.db.collection(...)` across repositories, controllers, and 100+ aggregation pipelines (`$unwind`, `$facet`, `$group`, `$objectToArray`).
3. **No Multi-Document ACID Transactions in Posnic:** Desktop Posnic runs a standalone `mongod` binary (no replica set), so `sale.service.js`, `sale.repository.js`, and `receiving.service.js` perform sequential writes without ACID transactions. Migrating to **Supabase PostgreSQL** solves this structurally with relational foreign keys, `NUMERIC(12,2)` money columns, `SELECT ... FOR UPDATE` row locks, and `BEGIN ... COMMIT` transactions.

---

## 2. Workspace State & Folder Structure

Pre-audit inspection of `git status` shows the legacy Electron shell (`src/`), desktop tests (`tests/`), `scripts/`, `order/`, `menu/`, and most of `frontend/` were removed in the working tree while preserving `.git` history as an immutable reference, leaving `api/`, `docs/`, `connectors/`, and `builds/` intact:

```text
e:\New folder\Ratail-bills\
├── api/                        # Complete Express 5.3 backend (primary reuse foundation)
│   ├── app.js                  # Express middleware stack, security, CORS, CSRF, SSE, routers
│   ├── server.js               # Standalone HTTP bootstrap, DB connection, boot migrations, workers
│   ├── package.json            # Backend manifest (Express 5.3, Mongoose 9.9.5, MongoDB 7.7, Jest 30)
│   ├── .env.example            # Per-installation secrets & optional integrations
│   ├── src/
│   │   ├── config/             # Secret verification, auth, field policy, demo mode, tokens
│   │   ├── constants/          # 22 domain constant modules (roles, POS permissions, sales, etc.)
│   │   ├── controllers/        # 46 HTTP controllers
│   │   ├── database/ & db/     # Tenant context (AsyncLocalStorage), model registry, migrations
│   │   ├── helpers/            # Tax, unit conversion, stock locations, search, sales helpers
│   │   ├── middleware/         # 38 middlewares (JWT+session auth, CSRF, XSS, rate limit, validators)
│   │   ├── models/             # 39 Mongoose & BaseModel classes
│   │   ├── realtime/           # Server-Sent Events (/api/events), Web Push, Webhooks
│   │   ├── repositories/       # 27 repositories (sale.repository.js alone is ~6,700 LOC)
│   │   ├── routes/             # 55 route groups (958 total endpoints incl. legacy PHP aliases)
│   │   ├── services/           # 190+ domain services (tax-engine, pricing-authority, whatsapp, etc.)
│   │   ├── session/            # TenantAwareSessionStore (connect-mongo)
│   │   ├── sync/               # Multi-till sync manifest (collections.json) & outbox
│   │   ├── utils/              # Currency, GTIN, barcodes, PDFKit generator, access resolver
│   │   └── validators/         # Joi / express-validator schemas
│   └── tests/                  # Backend Jest unit & integration suites
├── connectors/                 # Optional WhatsApp sidecar & external-sale idempotency SDK
├── docs/                       # 115+ architecture, GST gap analysis, API, and operational docs
├── builds/                     # Icons and packaging assets
└── frontend/                   # Residual legacy jQuery/HTML files (0% reused per mandate)
```

---

## 3. Existing Frameworks, Libraries & Integrations

- **HTTP & Security:** `express` (`^5.3.0`), `helmet` (`^8.3.0`), `cors` (`^2.8.6`), `hpp` (`^0.2.3`), `xss` (`^1.0.15`), `express-rate-limit` (`^8.7.1`), `compression` (`^1.8.2`), `cookie-parser` (`^1.4.7`).
- **Database (Current — To Migrate):** `mongodb` (`^7.7.0`), `mongoose` (`~9.9.5`), `mongoose-paginate-v2` (`^1.9.5`), `connect-mongo` (`^6.0.0`).
- **Auth & Crypto:** `jsonwebtoken` (`^9.0.3`), `bcryptjs` (`^3.0.3`), `express-session` (`^1.19.0`), Node `crypto`.
- **Validation & Documents:** `express-validator` (`^7.3.2`), `joi` (`^18.2.9`), `pdfkit` (`^0.20.2`), `exceljs` (`^4.4.0`), `qrcode` (`^1.5.4`).
- **Integrations:** Meta WhatsApp Cloud API HTTP builder (`whatsapp-providers.js` via `axios`), legacy `whatsapp-web.js` scraper (`whatsapp.service.js`), `nodemailer`, `@getbrevo/brevo`, optional `@aws-sdk/client-s3`.

---

## 4. Authentication & Authorization Audit

1. **Boot-Time Secret Verification (`api/src/config/verify-secrets.js`):** Refuses to start unless `JWT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY` (32 chars), and `ENCRYPTION_IV` (16 chars) are explicitly configured. No shared hardcoded secrets remain.
2. **Hybrid Session + JWT Authentication (`api/src/middleware/auth.js`):**
   - Supports `express-session` (`TenantAwareSessionStore` via `connect-mongo`) with reflected `X-XSRF-TOKEN` CSRF protection, plus `Authorization: Bearer <jwt>` and `jwt` `httpOnly` cookie.
   - Tracks `authVersion` per user so password or role changes immediately invalidate previously issued tokens.
   - Supports username/phone + `bcryptjs` password sign-in, allowing Indian shopkeepers to create accounts for sales staff who do not have personal email addresses.
3. **Roles, POS Permissions & Manager PIN (`api/src/constants/roles.constants.js`, `api/src/controllers/authorizations.controller.js`):**
   - Defines 8 system role presets (`owner`, `admin`, `store_manager`, `shift_supervisor`, `cashier`, `inventory_clerk`, `accountant`, `api`), granular `pos` permissions (`discount_apply`, `discount_max_percent`, `price_override`, `void_sale`, `refund`, etc.), and Manager PIN verification (`POST /api/authorizations/verify-pin`).
4. **Audited Authorization Vulnerabilities to Fix During Migration:**
   - `api/src/routes/index.js:71`: Route-level ACL (`enforceApiKeyAcl`) only runs on API keys, leaving browser/JWT requests dependent on ad-hoc controller checks (`invoices.controller.js:37` even uses fail-open `!== false`).
   - `api/src/utils/pos-permission.util.js:16`: `canPos()` fails **OPEN** (`if (!pos) return true`) when `user.access.pos` is absent.
   - Item and Sale endpoints return `company_price`, `cost_price`, and `total_companyprice` in JSON payloads even to `cashier` / `sales_staff` users.

**Auth Architecture Decision:** Retain and harden **backend-managed authentication** (`bcryptjs` + `httpOnly` cookie/JWT + PostgreSQL session & `manager_approvals` tables) with centralized fail-closed RBAC middleware and response-level financial field redaction. Do **not** introduce Supabase Auth alongside backend auth, preventing dual-auth conflicts while preserving email-optional staff logins and in-screen Manager PIN approvals.

---

## 5. Environment Variables, Testing & Deployment Audit

- **Current `.env.example` (`api/.env.example`):** Defines `JWT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `ENCRYPTION_IV`, `MONGODB_URI`, `PORT`, `NODE_ENV`, plus optional S3/Brevo/MSG91/AI variables.
- **Target Single-Shop Environment Contract:** Replaces `MONGODB_URI` with `DATABASE_URL` (Supabase PostgreSQL URI, backend-only), optional `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` (backend-only, never exposed in `VITE_*`), and optional Meta WhatsApp Cloud API credentials (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`).
- **Existing Testing Setup:** `api/` uses Jest 30 (`api/jest.ci.config.js`, `api/tests/unit`, `api/tests/*.integration.cjs`) backed by `mongodb-memory-server`. Desktop E2E tests previously lived outside `api/`. For the new stack, backend unit/integration tests will run against PostgreSQL transactions and full browser E2E suites will run via **Playwright** across desktop, tablet, and Android mobile viewports.

---

## 6. Skills & External Repositories Verification (Section 4)

All 10 referenced GitHub repositories and local skill folders (`~/.claude/skills`, `~/.agents/skills`) were inspected prior to use:

| Repository / Skill | Upstream Verified | Local Availability | How It Is Applied Safely |
|---|---|---|---|
| `Leonxlnx/taste-skill` | `README.md` & `SKILL.md` v2.5.1 | Not pre-installed locally; rules read from upstream | Drives Phase 2's 3 design directions, anti-slop rules, calm surfaces, ≥44px touch targets, and viewport gates |
| `Manavarya09/design-extract` | `README.md` (`npx designlang <url>`) | Not pre-installed; **blocked on placeholder `[PASTE REFERENCE WEBSITE URL HERE]`** | Asking user for reference URL before running any extraction |
| `DavidHDev/react-bits` | `README.md` (`@react-bits/*-JS-TW`) | Ready for Phase 4 (`JS-TW` flavor) | 1 hero text animation + 1 subtle background on public homepage only |
| `greensock/gsap-skills` | `README.md` (`useGSAP`, `ScrollTrigger`) | Ready to install `gsap` + `@gsap/react` in Phase 4 | Subtle homepage hero scroll animation with `prefers-reduced-motion` guard |
| `jakubantalik/transitions.dev` | `README.md` | Motion tokens & patterns verified | Subtle 120–160ms route transitions; zero delay on POS billing |
| `pbakaus/impeccable` | `README.md` | Not pre-installed locally; rubric verified | Post-implementation homepage critique & polish in Phase 4 |
| `microsoft/playwright-cli` | `README.md` | Installable via npm (`node` v24.13.0 verified) | Full browser testing, screenshots, and bug/retest tracking in Phases 4–7 |
| `obra/superpowers`, `garrytan/gstack`, `open-gsd/gsd-core` | `README.md`s verified (`gsd-build/get-shit-done` archived Jun 26, 2026 → `open-gsd/gsd-core`) | Not pre-installed locally (local skills are SAST-only) | Combined without duplication: GSD spec docs → Superpowers TDD/root-cause → gstack review & evidence QA |

