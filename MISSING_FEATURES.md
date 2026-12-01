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
