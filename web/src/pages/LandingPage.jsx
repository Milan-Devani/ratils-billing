import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { ArrowRight, Barcode, CheckCircle2, Smartphone, ShieldCheck, ReceiptIndianRupee, Store } from 'lucide-react';
import { BrandMark } from '../components/layout/BrandMark';
import { Button } from '../components/ui/Button';
import { Card, Badge } from '../components/ui/Card';
import { SplitHeroText, SubtleLedgerDotGrid } from '../components/ui/ReactBitsHero';
import { apiClient } from '../lib/api';
import { getDefaultAppRoute } from '../config/navigation';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const RETAIL_VERTICALS = [
  { title: 'Clothing & Footwear', detail: 'Size, color, fabric & UK/India shoe size matrices with barcode tags.' },
  { title: 'Grocery & Kirana', detail: 'Loose & packed weights, batch/expiry tracking, fast counter scanning.' },
  { title: 'Electronics & Mobile', detail: 'RAM/storage variants, model compatibility, GST HSN tax invoices.' },
  { title: 'Cosmetics & Jewellery', detail: 'Shade, volume, 3% / 18% GST slabs, customer birthdays & WhatsApp bills.' },
];

export function LandingPage() {
  const heroContainerRef = useRef(null);
  const showcaseRef = useRef(null);
  const { status, user } = useSelector((state) => state.auth);
  const [publicShop, setPublicShop] = useState(null);

  useEffect(() => {
    apiClient.get('/public/shop-info').then((res) => setPublicShop(res.data?.data || null)).catch(() => {});
  }, []);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        if (!showcaseRef.current) return;
        gsap.fromTo(
          showcaseRef.current,
          { y: 20, autoAlpha: 0.94, scale: 0.99 },
          {
            y: 0,
            autoAlpha: 1,
            scale: 1,
            ease: 'power2.out',
            scrollTrigger: { trigger: showcaseRef.current, start: 'top 88%', end: 'top 45%', scrub: 0.4 },
          }
        );
      });
      return () => mm.revert();
    },
    { scope: heroContainerRef }
  );

  const primaryRoute = status === 'authenticated' && user ? getDefaultAppRoute(user) : '/login';

  return (
    <div ref={heroContainerRef} className="min-h-[100dvh] bg-[#F8F7F4] text-[#14181F]">
      <header className="sticky top-0 z-30 border-b border-[#E5E2DC] bg-[#F8F7F4]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <BrandMark subtitle={publicShop?.shop_name || 'Retail POS & Shop Ledger'} />
          <div className="flex items-center gap-3">
            <a href="#capabilities" className="hidden sm:inline-flex min-h-11 items-center px-3 text-sm font-medium text-[#525866] hover:text-[#14181F]">Capabilities</a>
            <Link to={primaryRoute}>
              <Button size="md" rightIcon={ArrowRight}>{status === 'authenticated' ? 'Open Counter' : 'Staff Sign In'}</Button>
            </Link>
          </div>
        </div>
      </header>
      {renderLandingBody({ publicShop, primaryRoute, status, showcaseRef })}
    </div>
  );
}

function renderLandingBody({ publicShop, primaryRoute, status, showcaseRef }) {
  return (
    <>
      <section className="relative overflow-hidden border-b border-[#E5E2DC] py-14 sm:py-20">
        <SubtleLedgerDotGrid />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-3xl">
            <Badge variant="brand" className="mb-4">
              {publicShop?.shop_name ? `${publicShop.shop_name} • Dedicated Shop Edition` : 'Built for Indian Retail Counters'}
            </Badge>
            <h1 className="font-display text-3xl font-extrabold leading-[1.15] tracking-tight text-[#14181F] sm:text-5xl">
              <SplitHeroText text="Fast barcode billing, accurate GST, and real daily profit on any screen." />
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#525866] sm:text-lg">
              Run your counter from an Android phone, tablet, or desktop computer. Every bill locks variant stock, calculates CGST/SGST or IGST on the server, and records true historical product margin.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link to={primaryRoute} className="w-full sm:w-auto">
                <Button size="lg" rightIcon={ArrowRight} className="w-full sm:w-auto">
                  {status === 'authenticated' ? 'Go to Shop Workspace' : 'Sign In to Counter'}
                </Button>
              </Link>
              <a href="#verticals" className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center rounded-lg border border-[#CFCAC0] bg-white px-5 py-3 text-sm font-medium text-[#14181F] hover:bg-[#F2EFE9]">
                Explore Shop Verticals
              </a>
            </div>
          </div>

          <div ref={showcaseRef} className="mt-12 rounded-xl border border-[#CFCAC0] bg-white p-4 sm:p-6 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DC] pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#14181F]">
                <Store className="h-4 w-4 text-[#0F6B4E]" />
                <span>Counter Ledger Architecture — Single-Shop PostgreSQL Isolation</span>
              </div>
              <span className="font-mono-num text-xs text-[#0F6B4E] font-medium">ACID Transactional Checkout</span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#525866]">
                  <Barcode className="h-4 w-4 text-[#0F6B4E]" /><span>Code 128 & Scanner Ready</span>
                </div>
                <p className="mt-2 text-sm font-medium text-[#14181F]">
                  Generate store barcodes, print 38×25mm or A4 sticker sheets, and scan via USB, Bluetooth, or phone camera.
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#525866]">
                  <ReceiptIndianRupee className="h-4 w-4 text-[#0F6B4E]" /><span>GST & Khata Precision</span>
                </div>
                <p className="mt-2 text-sm font-medium text-[#14181F]">
                  Split Cash + UPI tenders, partial credit bills, sequential credit notes, A4 GST PDFs, and 80mm thermal receipts.
                </p>
              </div>
              <div className="rounded-lg border border-[#E5E2DC] bg-[#F8F7F4] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#525866]">
                  <ShieldCheck className="h-4 w-4 text-[#0F6B4E]" /><span>Staff Margin Protection</span>
                </div>
                <p className="mt-2 text-sm font-medium text-[#14181F]">
                  Hide purchase prices from sales staff, enforce minimum margins, and approve special discounts with a Manager PIN.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
      {renderLandingSections({ primaryRoute, status })}
    </>
  );
}


function renderLandingSections({ primaryRoute, status }) {
  return (
    <>
      <section id="verticals" className="border-b border-[#E5E2DC] bg-white py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="font-display text-2xl font-bold text-[#14181F] sm:text-3xl">
            Tailored for everyday Indian retail counters
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-[#525866]">
            Configurable category attributes let each shop track the exact variant details its customers ask for.
          </p>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {RETAIL_VERTICALS.map((v) => (
              <Card key={v.title} className="p-5 bg-[#F8F7F4]/60">
                <h3 className="font-display text-base font-semibold text-[#14181F]">{v.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#525866]">{v.detail}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="capabilities" className="py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-center">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#14181F] sm:text-3xl">
              Works even when your shop has no desktop computer
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#525866]">
              Designed mobile-first for Android phones and tablets with large 44px+ touch controls, camera barcode support, and WhatsApp Cloud API invoice delivery.
            </p>
            <ul className="mt-5 space-y-2.5 text-sm text-[#14181F]">
              {[
                'Historical weighted-average cost profit reports (never distorted by new purchase prices)',
                'Immutable variant-level stock movement ledger with negative-stock protection',
                'Dedicated single-shop Supabase PostgreSQL database with one-click checksummed backups',
              ].map((pt) => (
                <li key={pt} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F6B4E]" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
          <Card className="p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#E6F4EE] text-[#0F6B4E]">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-[#14181F]">Ready to start billing?</h3>
                <p className="text-xs text-[#525866]">Sign in with your shop staff account to access your counter.</p>
              </div>
            </div>
            <div className="mt-5">
              <Link to={primaryRoute} className="block">
                <Button size="md" rightIcon={ArrowRight} className="w-full">
                  {status === 'authenticated' ? 'Continue to Dashboard' : 'Sign In Now'}
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </section>

      <footer className="border-t border-[#E5E2DC] bg-white py-6">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 text-xs text-[#525866]">
          <span>VyaparDesk Retail POS & Inventory • Single-Shop Isolated Deployment</span>
          <span>Backend logic adapted in part under GNU AGPL-3.0-only • Independent brand</span>
        </div>
      </footer>
    </>
  );
}

