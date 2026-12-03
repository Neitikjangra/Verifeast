import { CheckCircle2, FlaskConical, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import type { VerifiedSku } from '../types/verifeast';
import { ApothecaryImage, BatchQrCode } from './BatchQrCode';
import { BatchSafetyTrendChart } from './BatchSafetyTrendChart';
import { VerdictText } from './VerdictText';

interface ProductDetailModalProps {
  sku: VerifiedSku | null;
  onClose: () => void;
  onAddToBag: (
    sku: VerifiedSku,
    options: { isSubscription: boolean; cadenceDays: 15 | 30 | 45 }
  ) => void;
}

export function ProductDetailModal({
  sku,
  onClose,
  onAddToBag,
}: ProductDetailModalProps) {
  const [purchaseMode, setPurchaseMode] = useState<'once' | 'subscribe'>('once');
  const [cadenceDays, setCadenceDays] = useState<15 | 30 | 45>(
    sku?.recommendedCadenceDays ?? 30
  );

  if (!sku) return null;

  const subPrice = Math.round(
    sku.priceInr * (1 - sku.subscriptionDiscountPct / 100)
  );
  const displayPrice = purchaseMode === 'subscribe' ? subPrice : sku.priceInr;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181E1B]/55 backdrop-blur-xs p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-modal-title"
    >
      <div className="bg-[#F9F7F2] border border-[#E4DFD3] rounded-lg max-w-4xl w-full max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#F9F7F2] border-b border-[#E4DFD3]">
          <div className="flex items-center gap-3 text-xs text-[#5C645E]">
            <span className="font-semibold text-[#181E1B]">{sku.category}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Batch {sku.activeBatchId}</span>
            <span aria-hidden="true">·</span>
            <VerdictText verdict="Verified Pass" />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close batch dossier"
            className="p-2 text-[#5C645E] hover:text-[#181E1B] border border-[#E4DFD3] rounded-md bg-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 p-6 sm:p-8">
          {/* Left column: Visual + NABL QR Certificate */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E4DFD3] rounded-md overflow-hidden aspect-[4/3]">
              <ApothecaryImage
                src={sku.imageUrl}
                alt={sku.name}
                category={sku.category}
                batchId={sku.activeBatchId}
                title={sku.shortTitle}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="bg-white border border-[#E4DFD3] rounded-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#5C645E]">
                    QR Verification Record
                  </p>
                  <p className="font-mono text-sm font-semibold text-[#153B2E] mt-1 tabular-nums">
                    {sku.reportId}
                  </p>
                  <p className="text-xs text-[#5C645E] mt-1">
                    {sku.nablLabName} · EAN {sku.barcode}
                  </p>
                </div>
                <BatchQrCode
                  hash={sku.qrVerificationHash}
                  verifyCode={sku.activeBatchId}
                  size={84}
                  showLink
                />
              </div>

              <div className="pt-3 border-t border-[#E4DFD3] grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[#5C645E] block">Packing Date</span>
                  <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                    {sku.packingDate}
                  </span>
                </div>
                <div>
                  <span className="text-[#5C645E] block">Best Before</span>
                  <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                    {sku.bestBeforeDate}
                  </span>
                </div>
                <div>
                  <span className="text-[#5C645E] block">FSSAI Licence</span>
                  <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                    {sku.fssaiLicense}
                  </span>
                </div>
                <div>
                  <span className="text-[#5C645E] block">QR Hash</span>
                  <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                    {sku.qrVerificationHash}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right column: Contiguous purchase module + NABL analytical parameters */}
          <div className="lg:col-span-7 space-y-6">
            <div>
              <p className="text-xs text-[#5C645E]">
                {sku.producer} · {sku.origin}
              </p>
              <h2
                id="pdp-modal-title"
                className="font-display text-2xl sm:text-3xl font-semibold text-[#181E1B] mt-1 text-balance"
              >
                {sku.name}
              </h2>
              <p className="text-sm text-[#5C645E] mt-2 leading-relaxed">
                {sku.tastingNotes}
              </p>
            </div>

            {/* Freshness before you pay */}
            <div className="bg-[#F5F2EB] border border-[#E2DDD3] rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#112E24]">
                  Freshness locked before payment
                </p>
                <p className="text-xs text-[#5A625D] mt-0.5 tabular-nums">
                  Ships from verified Batch {sku.activeBatchId} · Packed{' '}
                  {sku.packingDate} · Best before {sku.bestBeforeDate}
                </p>
              </div>
              <span className="font-mono text-xs text-[#171D1A] tabular-nums">
                {sku.weight}
              </span>
            </div>

            {/* Purchase mode */}
            <div className="bg-white border border-[#E4DFD3] rounded-md p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPurchaseMode('once')}
                  className={`text-left p-3.5 rounded-md border transition-colors cursor-pointer ${
                    purchaseMode === 'once'
                      ? 'border-[#153B2E] bg-[#F9F7F2]'
                      : 'border-[#E4DFD3] bg-white hover:border-[#5C645E]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#181E1B]">
                      Single Jar
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#181E1B] tabular-nums">
                      ₹{sku.priceInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C645E] mt-1">
                    One-time verified batch delivery
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPurchaseMode('subscribe')}
                  className={`text-left p-3.5 rounded-md border transition-colors cursor-pointer ${
                    purchaseMode === 'subscribe'
                      ? 'border-[#153B2E] bg-[#F9F7F2]'
                      : 'border-[#E4DFD3] bg-white hover:border-[#5C645E]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#153B2E]">
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      Honest Refill ({sku.subscriptionDiscountPct}% off)
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#153B2E] tabular-nums">
                      ₹{subPrice.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C645E] mt-1">
                    One-tap skip, pause, or cancel anytime
                  </p>
                </button>
              </div>

              {purchaseMode === 'subscribe' && (
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4DFD3]">
                  <span className="text-xs font-medium text-[#5C645E]">
                    Household refill cadence
                  </span>
                  <div className="flex items-center gap-1.5">
                    {([15, 30, 45] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setCadenceDays(days)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap cursor-pointer ${
                          cadenceDays === days
                            ? 'bg-[#153B2E] text-[#F9F7F2] border-[#153B2E]'
                            : 'bg-white text-[#181E1B] border-[#E4DFD3]'
                        }`}
                      >
                        Every {days} days
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  onAddToBag(sku, {
                    isSubscription: purchaseMode === 'subscribe',
                    cadenceDays,
                  });
                  onClose();
                }}
                className="w-full py-3 px-5 bg-[#153B2E] hover:bg-[#0F2C22] text-[#F9F7F2] text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                Add Batch {sku.activeBatchId} to Bag — ₹
                {displayPrice.toLocaleString('en-IN')}
              </button>
            </div>

            {/* NABL Lab Report Parameters */}
            <div className="bg-white border border-[#E4DFD3] rounded-md overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4DFD3] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FlaskConical
                    className="w-4 h-4 text-[#153B2E]"
                    aria-hidden="true"
                  />
                  <h3 className="text-sm font-semibold text-[#181E1B]">
                    Verification &amp; Statutory Benchmarks
                  </h3>
                </div>
                <span className="font-mono text-xs text-[#5C645E] tabular-nums">
                  {sku.labParameters.length} checks passed
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4DFD3] bg-[#F9F7F2] text-[#5C645E]">
                      <th className="py-2.5 px-4 font-medium">What Was Checked</th>
                      <th className="py-2.5 px-4 font-medium">How It Was Checked</th>
                      <th className="py-2.5 px-4 font-medium">Result Found</th>
                      <th className="py-2.5 px-4 font-medium">Safe Benchmark</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4DFD3]">
                    {sku.labParameters.map((param) => (
                      <tr key={param.name} className="text-[#181E1B]">
                        <td className="py-2.5 px-4 font-medium">{param.name}</td>
                        <td className="py-2.5 px-4 text-[#5C645E]">
                          {param.method}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums">
                          {param.measured}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#5C645E] tabular-nums">
                          {param.limit}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex items-center gap-1 text-[#153B2E] font-semibold">
                            <CheckCircle2
                              className="w-3.5 h-3.5"
                              aria-hidden="true"
                            />
                            Pass
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <BatchSafetyTrendChart skuId={sku.id} productName={sku.name} />
          </div>
        </div>
      </div>
    </div>
  );
}
