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
