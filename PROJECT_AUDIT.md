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
