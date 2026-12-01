# License & Commercial Distribution Review

> **Note:** Technical engineering review of `LICENSE`, `THIRD-PARTY-NOTICES.md`, `docs/GOVERNANCE.md`, `package.json`, and `api/package.json`. Not formal legal advice; consult legal counsel prior to commercial launch.

---

## 1. Posnic Source License: GNU AGPL-3.0-only

- **Verified License:** Root `package.json` and `api/package.json` specify `"license": "AGPL-3.0-only"` (`LICENSE` — GNU Affero General Public License v3.0).
- **Copyright Structure (`docs/GOVERNANCE.md`):**
  - Core source copyright: **Posnic Innovations Private Limited** (Tamil Nadu, India).
  - Community contributions: Contributors retain their own copyright (DCO sign-off only; **no CLA**).

### Commercial & Network Deployment Implications
1. **Commercial Sales & Per-Shop Paid Deployments Are Permitted:** AGPL-3.0 §4 explicitly allows charging fees for setup, per-shop deployment hosting, support, training, and maintenance.
2. **AGPL-3.0 Section 13 (Remote Network Interaction):**
   - Because this web application adapts Posnic's AGPL-3.0 backend and serves shop users over HTTP(S), **AGPL-3.0 §13 requires** offering users interacting with that deployment a prominent, no-charge link (e.g., in Settings → About & Legal) to obtain the **Corresponding Source** of the modified application under AGPL-3.0-only.
   - **Shop Data Privacy Is Unaffected:** Corresponding Source covers application code only—never `.env` secrets, credentials, or any shop's PostgreSQL customer/sales data.
3. **Closed-Source Alternative:** If you wish to distribute a modified Posnic-derived backend *without* disclosing source code to your shop clients under AGPL-3.0, you must obtain a separate commercial license from Posnic Innovations (`info@posnic.com`), noting that community contributor commits cannot be relicensed without author consent (`docs/GOVERNANCE.md § Contributor copyright`).
4. **Required Notices (`LICENSE` §5):** Preserve Posnic copyright notices in adapted backend files, add clear modification dates/notices, and display Appropriate Legal Notices in the UI.

---

## 2. Trademark Boundaries (`docs/GOVERNANCE.md § Trademark`)

- **"Posnic" and Posnic logos are reserved trademarks** not licensed under AGPL-3.0.
- **Mandatory Actions:**
  - Use an **original product brand name, logo, and visual design** across the new React app, landing page, PDFs, and thermal receipts.
  - Never use `builds/512-posnic.png`, `posnic.svg`, or "Posnic" in product branding or domain names.
  - State provenance factually in legal notices only (*"Backend adapted in part from Posnic POS under AGPL-3.0-only; not affiliated with or endorsed by Posnic Innovations"*).

---

## 3. Third-Party Component Licenses & Eliminated Risks

Auditing `THIRD-PARTY-NOTICES.md` and `api/package.json` uncovered several restrictive or risky components in stock Posnic that our new architecture **eliminates cleanly**:

| Component in Stock Posnic | Original License / Terms | Risk | Disposition in New Architecture |
|---|---|---|---|
| **MongoDB Community Server (`mongod`)** | **SSPL-1.0** (Non-OSI copyleft) | Restrictive managed-hosting obligations | **ELIMINATED** — Migrating to **Supabase PostgreSQL** (PostgreSQL License, OSI-approved permissive) |
| **amCharts 4** (`frontend/static/.../amcharts`) | **Commercial** (watermark license) | Cannot be used unwatermarked commercially without paid license | **ELIMINATED** — Legacy frontend discarded; using **Recharts** (`MIT`) |
| **Dripicons & Typicons** (`frontend/static/style/icons`) | **CC BY-SA 4.0** | Share-alike & visible icon credit obligations | **ELIMINATED** — Legacy frontend discarded; using **Lucide React** (`ISC`) |
| **`whatsapp-web.js` + Puppeteer** | Apache-2.0 code, **violates Meta WhatsApp ToS** | Merchant phone-number ban risk & headless Chromium memory bloat | **REMOVED from active runtime** — Standardized on official **Meta WhatsApp Cloud API** (`axios`, `MIT`) |
| **Noto Sans Indic Receipt Fonts** | **SIL Open Font License 1.1** | Permissive; requires keeping `*-OFL.txt` notices | **SAFE TO RETAIN** for server-side Devanagari/Indic PDF invoice rendering |

---

## 4. License Compatibility of Planned New Stack & Tools

| Library / Tool | License | Commercial & AGPL-3.0 Compatibility |
|---|---|---|
| React, React Router, Vite, Redux Toolkit | MIT | Fully compatible |
| Tailwind CSS, Radix UI / shadcn/ui, Lucide React | MIT / ISC | Fully compatible |
| React Hook Form, Zod, Recharts, Axios | MIT | Fully compatible |
| `pg` (node-postgres), `connect-pg-simple`, `@supabase/supabase-js` | MIT / BSD | Fully compatible |
| `express`, `helmet`, `cors`, `bcryptjs`, `jsonwebtoken`, `pdfkit`, `exceljs` | MIT | Fully compatible |
| `bwip-js` / `jsbarcode` (Code 128 barcode rendering) | MIT | Fully compatible |
| React Bits (`DavidHDev/react-bits`) | MIT + Commons Clause | Free for personal & commercial applications (only forbids reselling the component library itself) |
| GSAP (`gsap`, `@gsap/react` + `ScrollTrigger`) | GSAP Standard No-Charge / Webflow free commercial license | Compatible for single-shop deployments without multi-tenant SaaS subscription paywalls |
| Transitions.dev | Commercial-app friendly license (tooling MIT) | Free to ship inside unlimited commercial client applications |
| Playwright (`@playwright/test`, `@playwright/cli`) | Apache-2.0 | Dev/QA dependency only; not shipped in runtime |

---

## 5. Attribution & Governance Rules (`AGENTS.md` & `CLAUDE.md`)

1. **Human Contributors Only:** Never list any AI assistant, model, bot, or coding tool in `package.json`, git commit authors/co-authors, DCO sign-offs, changelogs, READMEs, or UI credits.
2. **Verification Check:** Run `npm run check:attribution` (or verify git log & source headers) before finalizing commits or pull requests.

