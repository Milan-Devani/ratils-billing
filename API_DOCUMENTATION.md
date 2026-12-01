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
- `POST /api/v1/auth/login` — Username/phone + password login (sets `httpOnly` cookie + returns CSRF/session metadata)
- `POST /api/v1/auth/logout` — Revoke active session
- `GET /api/v1/auth/me` — Current user profile, resolved role permissions, and shop public config
- `PATCH /api/v1/auth/password` — Change own password (increments `auth_version`)
- `POST /api/v1/auth/verify-manager-pin` — Validate Manager/Owner PIN for restricted POS discount, below-cost override, price edit, cancellation, or return; returns short-lived single-use `approvalToken`

### B. Products, Categories, Attributes, Variants & Barcodes
- `GET / POST /api/v1/categories` | `PUT / DELETE /api/v1/categories/:id`
- `GET / POST /api/v1/attributes` | `PUT / DELETE /api/v1/attributes/:id` — Configurable vertical & custom attributes (`Size`, `Color`, `Shade`, `Storage`, `Weight`, `Expiry`, etc.)
- `GET / POST /api/v1/products` | `GET / PUT / PATCH /api/v1/products/:id` (`PATCH /:id/archive` — safe archive instead of hard delete when referenced)
- `POST /api/v1/products/import` | `GET /api/v1/products/export` — CSV/Excel import with row-level validation & export
- `GET / POST /api/v1/variants` | `PUT / PATCH /api/v1/variants/:id` — Variant-level SKU, barcode, attributes, cost, MRP, selling price, stock
- `GET /api/v1/barcodes/lookup?code=...` — Sub-50ms exact barcode/SKU lookup for POS scanner
- `POST /api/v1/barcodes/generate` — Generate collision-free Code 128 barcode(s)
- `POST /api/v1/barcodes/labels/pdf` — Render single or bulk barcode sticker sheet/roll PDF
