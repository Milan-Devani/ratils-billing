# VyaparDesk — Retail POS Design System ("Bazaar Ledger")

## 1. Design Exploration & Selection Summary

Using **Taste (`design-taste-frontend`)** principles (plain merchant-first copy, zero AI-slop/violet gradients, flat calm surfaces for physical commerce, single button/card/radius scale, ≥44px touch targets with ≥8px spacing, and `prefers-reduced-motion` safety), three candidate directions were evaluated:

1. **Direction 1 — "Bazaar Ledger" (Selected):** Warm Alabaster `#F8F7F4` canvas, Pure White `#FFFFFF` cards, `#E5E2DC` 1px borders, Deep Forest Emerald `#0F6B4E` primary CTA, Ink Slate `#14181F` typography (`Plus Jakarta Sans` + `Inter` + `JetBrains Mono` `tabular-nums`).
2. **Direction 2 — "Counterline Industrial":** Cool Slate `#F1F5F9` canvas, `#0F172A` dark sidebar rail, Signal Cobalt `#1D4ED8`, `IBM Plex Sans/Mono`. Strong for desktop grocery counters, less approachable on mobile phones for boutique merchants.
3. **Direction 3 — "Studio Merchant":** Warm Sand `#FAF6F1`, Terracotta `#B44C27`, `Outfit` + `Source Sans 3`. Warm for apparel/cosmetics, but Terracotta collides visually with red/amber warning/error states.

**Design Extract Status:** Skipped intentionally — no reference website URL was provided (`[PASTE REFERENCE WEBSITE URL HERE]`). No reference URL was invented.

---

## 2. Core Design Tokens

### Color System
- **Canvas Background (`--bg-canvas`):** `#F8F7F4`
- **Card / Surface (`--bg-surface`):** `#FFFFFF`
- **Subtle Muted Surface (`--bg-muted`):** `#F2EFE9`
- **Border Subtle (`--border-subtle`):** `#E5E2DC`
- **Border Strong (`--border-strong`):** `#CFCAC0`
- **Text Primary (`--text-primary`):** `#14181F` (`15.8:1` AAA contrast)
- **Text Secondary (`--text-secondary`):** `#525866` (`7.1:1` AA/AAA contrast)
- **Brand Primary (`--brand-primary`):** `#0F6B4E` (Hover `#0B533C`, Tint `#E6F4EE`)
- **Semantic Statuses:**
  - Success / Paid / In Stock: `#15803D` on `#DCFCE7`
  - Warning / Partial / Low Stock: `#B45309` on `#FEF3C7`
  - Danger / Unpaid / Out of Stock / Destructive: `#B91C1C` on `#FEE2E2`
  - Info / GST / Neutral Tag: `#1D4ED8` on `#DBEAFE`

### Typography & Numeric Alignment
- **Display & Headings:** `Plus Jakarta Sans`, weights `600`, `700` (`letter-spacing: -0.02em`)
- **Interface, Forms & Tables:** `Inter`, weights `400`, `500`, `600`
- **Currency (`₹`), GST, Barcodes, SKUs & Quantities:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` so columns of Indian currency (`₹1,24,500.00`) align vertically to the decimal point.

### Spacing, Radius & Touch Ergonomics
- **Radius Scale:** Single cohesive scale — `8px` (`rounded-lg`) for inputs, buttons, and cards; `12px` (`rounded-xl`) for modals and drawers; `9999px` (`rounded-full`) for compact status badges.
- **Touch Targets:** Minimum `44px` (`h-11`) height on mobile interactive controls and navigation items, with `>= 8px` (`gap-2`) separation between adjacent tap targets.
- **Motion Budget:**
  - Route transitions: `140ms` opacity + `4px` vertical settle (`Transitions.dev` token), disabled on `/app/pos` and under `prefers-reduced-motion: reduce`.
  - Homepage Hero: 1 React Bits `SplitText` headline, 1 subtle React Bits `DotGrid` background, and 1 GSAP `ScrollTrigger` hero showcase frame wrapped in `gsap.matchMedia()`.


---

## 3. Impeccable Design Critique & Polish Log

After rendering the live application in Chromium across Desktop (`1440×900`), Tablet (`768×1024`), and Android Mobile (`390×844` & `320px`), an **Impeccable** critique & polish pass resolved six concrete UX, accessibility, and visual issues:

1. **Hero Animated Text Accessibility (`SplitHeroText`)**: Preserved natural DOM space text nodes (`' '`) between animated words so screen readers, browser search, and text copy-paste read separated English words rather than concatenated characters.
2. **Sidebar Readability & Shop Subtitle Truncation**: Widened desktop expanded sidebar from `248px` to `260px` so `"Categories and Attributes"` never truncates with an ellipsis, and constrained `BrandMark` shop subtitles to a crisp single line inside the `64px` header.
3. **Mobile Top-Bar Breathing Room (`390px`)**: Hid the state pill badge below `lg` viewports using an explicit responsive wrapper so long Indian shop names remain readable alongside the `+ POS` action and quick-search button.
4. **Symmetric Multi-Horizon Sales Strip**: Replaced asymmetric `divide-y` mobile rules with balanced bordered ledger tiles across 2-column mobile, 3-column tablet, and 6-column desktop grids.
5. **Chart Legibility**: Added `₹` compact Y-axis formatting (`₹1.5k`), uppercase tender labels (`UPI`, `CASH`), and explicit data-point markers so both single-day (`Today`) and multi-day (`Last 7 days`, `This month`) views remain immediately legible.
6. **Role-Safe Navigation Actions**: Made secondary workspace back-links permission-aware so `Sales Staff` (who lack `dashboard.read`) see `Back to Counter POS` rather than an unauthorized Dashboard link.
