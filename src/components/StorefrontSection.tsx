import {
  ArrowRight,
  ArrowUpRight,
  Plus,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import {
  CATEGORY_IMAGES,
  HERO_IMAGE,
  VERIFEAST_LOGO_URL,
} from '../data/verifeastData';
import type { FoodCategory, VerifiedSku } from '../types/verifeast';
import { ApothecaryImage } from './BatchQrCode';
import { VerdictText } from './VerdictText';

interface StorefrontSectionProps {
  skus: VerifiedSku[];
  onOpenPassport: () => void;
  onOpenIndex: () => void;
  onOpenFailWall: () => void;
  onSelectSku: (sku: VerifiedSku) => void;
  onQuickAdd: (sku: VerifiedSku) => void;
}

const CATEGORIES: Array<'All' | FoodCategory> = [
  'All',
  'Spices',
  'Cold-Pressed Oils',
  'Dairy & Pantry',
];

export function StorefrontSection({
  skus,
  onOpenPassport,
  onOpenIndex,
  onOpenFailWall,
  onSelectSku,
  onQuickAdd,
}: StorefrontSectionProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | FoodCategory>(
    'All'
  );

  const filteredSkus =
    selectedCategory === 'All'
      ? skus
      : skus.filter((s) => s.category === selectedCategory);

  const featuredHeroSku = skus[0];

  return (
    <div className="space-y-24 pb-24">
      {/* Luxury Editorial Hero */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-10 sm:pt-12 space-y-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
          <div className="lg:col-span-7 space-y-5">
            <h1 className="font-display text-4xl sm:text-6xl font-semibold tracking-tight leading-[1.03] text-[#2B151B] text-balance">
              Real Indian Staples{' '}
              <span className="block text-[#2B151B]/45 font-normal italic">
                Verified By Data &amp; Lot
              </span>
            </h1>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenPassport}
                className="inline-flex items-center gap-2 px-6 py-3 text-xs sm:text-sm font-semibold text-[#FAF8F4] bg-[#112E24] hover:bg-[#0A2018] rounded-full transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Scan Any Jar in Pantry Passport</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
              <a
                href="#verified-catalog"
                className="inline-flex items-center gap-2 px-6 py-3 text-xs sm:text-sm font-semibold text-[#2B151B] bg-[#FAF8F4] border border-[#E2DDD3] hover:border-[#112E24] rounded-full transition-colors whitespace-nowrap"
              >
                Explore {skus.length} Verified SKUs
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center gap-4 lg:justify-end">
            <div className="w-20 h-20 rounded-xl overflow-hidden border border-[#E2DDD3] bg-[#FAF8F4] shrink-0 p-1">
              <img
                src={VERIFEAST_LOGO_URL}
                alt="Verifeast — Every bite deserves verified trust"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-xs text-[#5A625D] leading-relaxed">
                About 1 in 5 Indian retail food samples failed safety checks in
                2025–26. Verifeast cross-checks real retail EANs against Open
                Food Facts, verified Indian retail registries, openFDA recalls,
                and NABL lab COAs.
              </p>
            </div>
          </div>
        </div>

        {/* Full-Bleed Architectural Hero Frame */}
        <div className="relative rounded-2xl overflow-hidden border border-[#E2DDD3] bg-[#112E24] min-h-[400px] sm:min-h-[500px]">
          <ApothecaryImage
            src={HERO_IMAGE}
            alt="Culinary spices and apothecary pantry showcase on travertine stone"
            category="Spices"
            title="Verified Retail & Lab Proof"
            className="w-full h-[400px] sm:h-[500px] object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#171D1A]/85 via-[#171D1A]/20 to-transparent" />

          <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="flex flex-wrap items-center gap-6 text-xs font-medium text-[#FAF8F4]">
              <a
                href="#verified-catalog"
                className="inline-flex items-center gap-1.5 hover:underline whitespace-nowrap"
              >
                <span>Verified Retail Store</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={onOpenPassport}
                className="inline-flex items-center gap-1.5 hover:underline whitespace-nowrap cursor-pointer"
              >
                <span>Pantry Passport</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenFailWall}
                className="inline-flex items-center gap-1.5 hover:underline whitespace-nowrap cursor-pointer"
              >
                <span>Public Fail Wall</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {featuredHeroSku && (
              <div className="bg-[#171D1A]/85 backdrop-blur-md border border-white/15 rounded-xl p-4 flex items-center gap-4 max-w-sm text-[#FAF8F4]">
                <ApothecaryImage
                  src={featuredHeroSku.imageUrl}
                  alt={featuredHeroSku.shortTitle}
                  category={featuredHeroSku.category}
                  className="w-14 h-14 rounded-lg object-cover shrink-0 border border-white/15"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">
                    {featuredHeroSku.shortTitle}
                  </p>
                  <p className="font-mono text-[11px] text-[#F5F2EB]/75 tabular-nums truncate">
                    EAN {featuredHeroSku.barcode} · {featuredHeroSku.weight}
                  </p>
                  <p className="font-mono text-xs font-semibold text-[#B87333] mt-0.5 tabular-nums">
                    ₹{featuredHeroSku.priceInr.toLocaleString('en-IN')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onQuickAdd(featuredHeroSku)}
                  aria-label={`Add ${featuredHeroSku.shortTitle} to bag`}
                  className="w-9 h-9 rounded-full bg-[#FAF8F4] text-[#112E24] hover:bg-[#F5F2EB] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Editorial Craft & Lab Proof Intro */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-7">
            <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#2B151B] leading-[1.1] text-balance">
              Pure Spices &amp; Wood-Pressed Oils{' '}
              <span className="italic font-normal text-[#112E24] block sm:inline">
                Proven By Lot
              </span>
            </h2>
          </div>

          <div className="md:col-span-5 flex items-center gap-4 justify-start md:justify-end">
            <div className="w-28 h-20 rounded-xl overflow-hidden border border-[#E2DDD3] bg-[#FAF8F4]">
              <ApothecaryImage
                src={CATEGORY_IMAGES.Spices}
                alt="Single-origin Lakadong turmeric spice"
                category="Spices"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="w-28 h-20 rounded-xl overflow-hidden border border-[#E2DDD3] bg-[#FAF8F4]">
              <ApothecaryImage
                src={CATEGORY_IMAGES['Cold-Pressed Oils']}
                alt="Cold-pressed wood ghani oil bottle"
                category="Cold-Pressed Oils"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-6 border-t border-[#E2DDD3] items-start">
          <div className="md:col-span-2 font-mono text-xs text-[#5A625D] tabular-nums">
            01.
          </div>
          <div className="md:col-span-4">
            <h3 className="font-display text-xl font-semibold text-[#2B151B]">
              Proof Beyond{' '}
              <span className="italic font-normal">Packaging Claims</span>
            </h3>
          </div>
          <div className="md:col-span-6 space-y-3">
            <p className="text-sm text-[#5A625D] leading-relaxed">
              Quick-commerce apps optimize for ten-minute delivery rather than
              chemical purity, and self-published brand badges rarely cover
              rivals. Verifeast procures sealed retail samples blindly, screens
              them at ISO/IEC 17025 NABL laboratories, and publishes every pass
              and fail result openly.
            </p>
            <button
              type="button"
              onClick={onOpenIndex}
              className="text-xs font-semibold text-[#112E24] hover:underline cursor-pointer"
            >
              Compare retail brands in Verifeast Index →
            </button>
          </div>
        </div>
      </section>

      {/* Deep Forest Split Laboratory Showcase */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <div className="bg-[#112E24] text-[#FAF8F4] rounded-2xl p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 bg-[#FAF8F4] text-[#171D1A] rounded-xl p-6 flex flex-col justify-between space-y-6">
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <span className="font-semibold text-[#112E24] block">
                  HPLC &amp; GC-MS Screening
                </span>
                <span className="text-[#5A625D]">
                  Screens spices for Sudan III, Metanil Yellow, and lead salts
                </span>
              </div>
              <div className="space-y-1 text-right">
                <span className="font-semibold text-[#112E24] block">
                  FAME Oil Authenticity
                </span>
                <span className="text-[#5A625D]">
                  Verifies pure sesame, mustard, coconut, and groundnut lipids
                </span>
              </div>
            </div>

            <div className="aspect-[16/10] rounded-lg overflow-hidden border border-[#E2DDD3] bg-white">
              <ApothecaryImage
                src="/src/assets/images/luxury_byadgi_chilli_1796128683443.jpg"
                alt="Cold-milled Byadgi chilli apothecary jar"
                category="Spices"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="bg-[#112E24] text-[#FAF8F4] rounded-lg p-4 flex items-center justify-between gap-4">
              <p className="text-xs leading-relaxed">
                Exact batch number, packing date, and best-before date are shown
                before checkout—never hidden until delivery.
              </p>
              <QrCode
                className="w-5 h-5 text-[#B87333] shrink-0"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col justify-between space-y-8 py-2">
            <div className="space-y-3">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold leading-tight text-balance">
                The Verifeast Standard{' '}
                <span className="italic font-normal text-[#F5F2EB]/85 block">
                  Zero Compromise
                </span>
              </h2>
              <p className="text-sm text-[#F5F2EB]/80 leading-relaxed max-w-md">
                Scan any jar already sitting in your kitchen via EAN barcode or
                label camera capture, review its live retail ingredients and
                NABL status, and replace only what fails or stays unverified.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-end">
              <div className="space-y-4">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold">
                    Honest Usage-Based Refills
                  </h3>
                  <p className="text-xs text-[#F5F2EB]/75 leading-relaxed">
                    Every jar ships with its unique QR lab hash, paired with
                    one-tap skip, pause, or cancel controls in your profile.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenPassport}
                  className="inline-flex items-center gap-3 group cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-full bg-[#FAF8F4] text-[#112E24] flex items-center justify-center group-hover:scale-105 transition-transform">
                    <ArrowUpRight className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-semibold text-[#FAF8F4] group-hover:underline">
                    Open Pantry Passport
                  </span>
                </button>
              </div>

              <div className="rounded-xl overflow-hidden border border-white/15 bg-[#0A2018] p-4 space-y-2.5">
                <div className="aspect-[4/3] rounded-lg overflow-hidden">
                  <ApothecaryImage
                    src="/src/assets/images/luxury_virgin_coconut_oil_1796128686697.jpg"
                    alt="Tiptur Virgin Coconut Oil apothecary jar"
                    category="Cold-Pressed Oils"
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="text-xs font-semibold text-[#FAF8F4]">
                  Recall Radar Protection
                </p>
                <p className="text-[11px] text-[#F5F2EB]/75">
                  Automatic alerts and ledger refunds if any batch ever flags
                  post-release.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Verified Batch Catalog (Spices, Cold-Pressed Oils, Dairy & Pantry) */}
      <section
        id="verified-catalog"
        className="max-w-[1200px] mx-auto px-4 sm:px-6 space-y-8"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#E2DDD3] pb-6">
          <div className="space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#2B151B] text-balance">
              Shop Verified{' '}
              <span className="italic font-normal text-[#112E24]">Retail SKUs</span>
            </h2>
            <p className="text-sm text-[#5A625D] max-w-2xl">
              {skus.length} real Indian pantry products verified across the Indian
              retail barcode registry and Open Food Facts—screened against openFDA
              recalls and FSSAI standards across spices, cold-pressed oils,
              jaggery, and millet flour.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter verified batches by category"
            className="flex flex-wrap items-center gap-1.5 bg-[#FAF8F4] p-1 rounded-lg border border-[#E2DDD3]"
          >
            {CATEGORIES.map((category) => {
              const active = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(category)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#112E24] text-[#FAF8F4]'
                      : 'text-[#5A625D] hover:text-[#171D1A]'
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
          {filteredSkus.map((sku, idx) => {
            const isForestFeatured = idx === 0 || idx === 5;
            return (
              <article
                key={sku.id}
                className={`rounded-2xl overflow-hidden border flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 ${
                  isForestFeatured
                    ? 'bg-[#112E24] border-[#112E24] text-[#FAF8F4]'
                    : 'bg-[#FAF8F4] border-[#E2DDD3] text-[#171D1A]'
                }`}
              >
                <div>
                  <button
                    type="button"
                    onClick={() => onSelectSku(sku)}
                    className="block w-full text-left cursor-pointer"
                  >
                    <div
                      className={`aspect-[4/3] w-full overflow-hidden border-b ${
                        isForestFeatured
                          ? 'bg-[#0A2018] border-white/10'
                          : 'bg-[#F5F2EB] border-[#E2DDD3]'
                      }`}
                    >
                      <ApothecaryImage
                        src={sku.imageUrl}
                        alt={sku.name}
                        category={sku.category}
                        batchId={sku.activeBatchId}
                        title={sku.shortTitle}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </button>

                  <div className="p-5 space-y-3">
                    <div
                      className={`flex items-center justify-between gap-2 text-xs ${
                        isForestFeatured ? 'text-[#F5F2EB]/75' : 'text-[#5A625D]'
                      }`}
                    >
                      <span className="truncate">
                        {sku.category} · {sku.weight}
                      </span>
                      {!isForestFeatured ? (
                        <VerdictText verdict="Verified Pass" />
                      ) : (
                        <span className="font-semibold text-[#B87333] whitespace-nowrap">
                          Verified Pass
                        </span>
                      )}
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectSku(sku)}
                        className="text-left cursor-pointer group"
                      >
                        <h3 className="text-base font-semibold group-hover:underline">
                          {sku.name}
                        </h3>
                      </button>
                      <p
                        className={`text-xs mt-1 ${
                          isForestFeatured ? 'text-[#F5F2EB]/75' : 'text-[#5A625D]'
                        }`}
                      >
                        {sku.producer} · {sku.origin}
                      </p>
                    </div>

                    <div
                      className={`pt-3 border-t grid grid-cols-2 gap-2 text-xs ${
                        isForestFeatured ? 'border-white/15' : 'border-[#E2DDD3]'
                      }`}
                    >
                      <div>
                        <span
                          className={`block ${
                            isForestFeatured
                              ? 'text-[#F5F2EB]/70'
                              : 'text-[#5A625D]'
                          }`}
                        >
                          EAN Barcode
                        </span>
                        <span className="font-mono font-medium tabular-nums">
                          {sku.barcode}
                        </span>
                      </div>
                      <div>
                        <span
                          className={`block ${
                            isForestFeatured
                              ? 'text-[#F5F2EB]/70'
                              : 'text-[#5A625D]'
                          }`}
                        >
                          Lot / Shelf Life
                        </span>
                        <span className="font-mono tabular-nums">
                          {sku.packingDate} · {sku.bestBeforeDate}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className={`px-5 py-4 border-t flex items-center justify-between gap-3 ${
                    isForestFeatured
                      ? 'bg-[#0A2018] border-white/10'
                      : 'bg-white border-[#E2DDD3]'
                  }`}
                >
                  <div>
                    <span className="font-mono text-base font-semibold tabular-nums">
                      ₹{sku.priceInr.toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`block text-[11px] tabular-nums ${
                        isForestFeatured ? 'text-[#F5F2EB]/70' : 'text-[#5A625D]'
                      }`}
                    >
                      Refill ₹
                      {Math.round(
                        sku.priceInr * (1 - sku.subscriptionDiscountPct / 100)
                      ).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectSku(sku)}
                      className={`px-3.5 py-2 text-xs font-medium rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                        isForestFeatured
                          ? 'bg-transparent border-white/25 text-[#FAF8F4] hover:border-white'
                          : 'bg-[#FAF8F4] border-[#E2DDD3] text-[#112E24] hover:border-[#112E24]'
                      }`}
                    >
                      Verify Dossier
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickAdd(sku)}
                      aria-label={`Add ${sku.shortTitle} to bag`}
                      className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        isForestFeatured
                          ? 'bg-[#FAF8F4] text-[#112E24] hover:bg-[#F5F2EB]'
                          : 'bg-[#112E24] text-[#FAF8F4] hover:bg-[#0A2018]'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Dark Forest Lab Proof Band */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <div className="bg-[#112E24] text-[#FAF8F4] rounded-2xl p-8 sm:p-12 space-y-10">
          <div className="text-center space-y-3 max-w-xl mx-auto">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-balance">
              Every Jar.{' '}
              <span className="italic font-normal block">
                Tested Before It Ships.
              </span>
            </h2>
            <button
              type="button"
              onClick={onOpenFailWall}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#FAF8F4] text-[#112E24] rounded-full hover:bg-[#F5F2EB] transition-colors cursor-pointer"
            >
              <span>Inspect the Public Fail Wall</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-4 space-y-6 text-xs">
              <div className="p-4 rounded-xl border border-white/15 bg-[#0A2018]/75 space-y-1">
                <span className="font-semibold text-[#B87333] block">
                  Zero Synthetic Dyes or Toxins
                </span>
                <p className="text-[#F5F2EB]/80">
                  Every lot is screened for Sudan I–IV dyes, Metanil Yellow,
                  argemone alkaloids, and heavy metals.
                </p>
              </div>
              <div className="p-4 rounded-xl border border-white/15 bg-[#0A2018]/75 space-y-1">
                <span className="font-semibold text-[#B87333] block">
                  Freshness Before Checkout
                </span>
                <p className="text-[#F5F2EB]/80">
                  Exact batch code, packing date, and best-before shown prior to
                  payment.
                </p>
              </div>
            </div>

            <div className="lg:col-span-4">
              <div className="aspect-square rounded-2xl overflow-hidden border border-white/15 bg-[#0A2018]">
                <ApothecaryImage
                  src="/src/assets/images/luxury_jaggery_ragi_jar_1796128686055.jpg"
                  alt="Mandya unbleached cane jaggery and sprouted millet apothecary jars"
                  category="Dairy & Pantry"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-4 space-y-6 text-xs">
              <div className="p-4 rounded-xl border border-white/15 bg-[#0A2018]/75 space-y-1">
                <span className="font-semibold text-[#B87333] block">
                  Scannable Batch QR Certificate
                </span>
                <p className="text-[#F5F2EB]/80">
                  Each lid carries an ISO/IEC 17025 NABL lab verification QR
                  resolving directly to its test measurements.
                </p>
              </div>
              <div className="p-4 rounded-xl border border-white/15 bg-[#0A2018]/75 space-y-1">
                <span className="font-semibold text-[#B87333] block">
                  Targeted Recall Radar
                </span>
                <p className="text-[#F5F2EB]/80">
                  Alerts reach only households holding an affected batch, with
                  instant ledger refunds.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Chain-of-Custody Governance Band (No fake testimonials) */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6">
        <div className="bg-[#FAF8F4] border border-[#E2DDD3] rounded-2xl p-8 sm:p-10 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2DDD3] pb-5">
            <div>
              <p className="text-xs font-semibold text-[#112E24] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                Independent Chain-of-Custody Protocol
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#2B151B] mt-1">
                How Every Lot Earns Verifeast Clearance
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenIndex}
              className="text-xs font-semibold text-[#112E24] hover:underline cursor-pointer self-start sm:self-auto"
            >
              Inspect NABL Lab Index →
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-xs leading-relaxed">
            <div className="space-y-2">
              <span className="font-mono text-[#B87333] font-semibold">01</span>
              <h3 className="text-sm font-semibold text-[#2B151B]">
                Live Retail Catalogue Indexing
              </h3>
              <p className="text-[#5A625D]">
                Every storefront SKU maps to a verified GS1 India EAN-13 barcode
                indexed across our Indian retail product registry and Open Food
                Facts.
              </p>
            </div>
            <div className="space-y-2">
              <span className="font-mono text-[#B87333] font-semibold">02</span>
              <h3 className="text-sm font-semibold text-[#2B151B]">
                openFDA &amp; FSSAI Surveillance
              </h3>
              <p className="text-[#5A625D]">
                Each SKU and scanned pantry jar is cross-checked against live
                openFDA food enforcement recalls, FSSAI regulations, and operator
                NABL lab reports.
              </p>
            </div>
            <div className="space-y-2">
              <span className="font-mono text-[#B87333] font-semibold">03</span>
              <h3 className="text-sm font-semibold text-[#2B151B]">
                Public Registry &amp; Right-of-Reply
              </h3>
              <p className="text-[#5A625D]">
                Clean records carry scannable QR provenance; official recalls and
                failed batches appear on the Public Fail Wall with source
                enforcement citations.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
