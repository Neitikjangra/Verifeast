import {
  Barcode,
  Camera,
  Check,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PASSPORT_SCAN_IMAGE } from '../data/verifeastData';
import type {
  DatasetSyncStatus,
  ExternalCatalogRecord,
  LabReportRecord,
  ScanAnalysisResult,
  VerifiedSku,
} from '../types/verifeast';
import { ApothecaryImage } from './BatchQrCode';
import { VerdictText } from './VerdictText';

export interface PassportQuickLookup {
  label: string;
  barcode: string;
}

interface PantryPassportSectionProps {
  datasetSyncStatus?: DatasetSyncStatus[];
  /** Quick lookups derived from the live registry (never hard-coded). */
  quickLookups?: PassportQuickLookup[];
  onSaveToPantry: (result: ScanAnalysisResult) => Promise<void>;
  onSelectSku: (sku: VerifiedSku) => void;
  onViewLabReport: (report: LabReportRecord, altSku?: VerifiedSku) => void;
}

export function PantryPassportSection({
  datasetSyncStatus = [],
  quickLookups = [],
  onSaveToPantry,
  onSelectSku,
  onViewLabReport,
}: PantryPassportSectionProps) {
  const [barcodeInput, setBarcodeInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogSuggestions, setCatalogSuggestions] = useState<ExternalCatalogRecord[]>([]);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [liveScanStatus, setLiveScanStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanAnalysisResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const stopCamera = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setLiveScanStatus(null);
  };

  useEffect(() => {
    return () => {
      if (scanTimerRef.current) {
        window.clearInterval(scanTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setCatalogSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/passport/catalog-search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data && Array.isArray(data.results)) {
            setCatalogSuggestions(data.results as ExternalCatalogRecord[]);
          }
        })
        .catch(() => {
          // Ignore transient autocomplete error
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const runPassportRequest = async (payload: {
    imageDataUrl?: string;
    barcode?: string;
    query?: string;
  }) => {
    setLoading(true);
    setError(null);
    setSavedNotice(false);
    try {
      const response = await fetch('/api/passport/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not complete Pantry Passport lookup.');
      }
      setResult(data as ScanAnalysisResult);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Inspection failed. Please verify the barcode or upload a clearer photo.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewDataUrl(reader.result);
        void runPassportRequest({ imageDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera capture is unavailable here. Upload a label photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });

      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (
              source: HTMLVideoElement
            ) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (DetectorCtor) {
        setLiveScanStatus('Auto-scanning QR & EAN barcodes…');
        const detector = new DetectorCtor({
          formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        scanTimerRef.current = window.setInterval(() => {
          const videoEl = videoRef.current;
          if (!videoEl || videoEl.readyState < 2) return;
          detector
            .detect(videoEl)
            .then((codes) => {
              const found = codes.find((c) => c.rawValue && c.rawValue.trim());
              if (found?.rawValue) {
                const rawVal = found.rawValue.trim();
                stopCamera();
                setBarcodeInput(rawVal);
                setPreviewDataUrl(null);
                void runPassportRequest({ barcode: rawVal });
              }
            })
            .catch(() => {
              // Ignore transient frame detection errors
            });
        }, 450);
      } else {
        setLiveScanStatus(
          'Live snapshot mode — tap Capture & Analyze to extract label via Gemini Vision.'
        );
      }
    } catch {
      setError('Camera permission denied. Upload a photo or enter a barcode.');
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    stopCamera();
    setPreviewDataUrl(dataUrl);
    void runPassportRequest({ imageDataUrl: dataUrl });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeInput.trim()) return;
    setPreviewDataUrl(null);
    void runPassportRequest({ barcode: barcodeInput.trim() });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setPreviewDataUrl(null);
    void runPassportRequest({ query: searchQuery.trim() });
  };

  const handleSave = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveToPantry(result);
      setSavedNotice(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save jar to your pantry.'
      );
    } finally {
      setSaving(false);
    }
  };

  const totalIndexed = datasetSyncStatus
    .filter((d) => d.sourcePlatform === 'Hugging Face' || d.sourcePlatform === 'Kaggle')
    .reduce((sum, d) => sum + d.recordCount, 0);

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="border-b border-[#E2DDD3] pb-6 space-y-2">
        <p className="text-xs font-medium text-[#112E24] tabular-nums">
          Verified Indian Retail Registry ({totalIndexed.toLocaleString('en-IN')} live SKUs) · Open Food Facts · openFDA · FSSAI Grounding
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#2B151B] text-balance">
          Pantry{' '}
          <span className="italic font-normal text-[#112E24]">Passport</span>
        </h1>
        <p className="text-sm sm:text-base text-[#5C645E] max-w-2xl">
          Enter any product barcode, upload a jar photo, or search real Indian
          retail products to check lab reports, openFDA &amp; FSSAI recalls, live
          ingredients, and verified alternatives.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left column: Barcode + Image Upload + Brand Search */}
        <div className="lg:col-span-5 space-y-6">
          {/* Barcode Lookup */}
          <div className="bg-white border border-[#DFDAD0] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Barcode className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#331B21]">
                1. Enter Product Barcode (EAN / UPC)
              </h2>
            </div>
            <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="e.g. 8901042958347 or 8904288611953"
                className="flex-1 px-3 py-2 font-mono text-sm bg-[#F7F5EF] border border-[#DFDAD0] rounded-lg text-[#181E1B] tabular-nums focus:outline-2 focus:outline-[#153B2E]"
              />
              <button
                type="submit"
                disabled={loading || !barcodeInput.trim()}
                className="px-4 py-2 text-xs font-semibold bg-[#153B2E] text-[#F9F7F2] rounded-lg hover:bg-[#0F2C22] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Lookup
              </button>
            </form>
            <p className="text-[11px] text-[#5C645E]">
              Queries Verifeast&apos;s Supabase lab reports &amp; live Open Food
              Facts global barcode API simultaneously.
            </p>
          </div>

          {/* Photo / Camera Label Scan */}
          <div className="bg-white border border-[#DFDAD0] rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#331B21]">
              2. Scan Jar Photo or Barcode Label
            </h2>

            {cameraActive ? (
              <div className="space-y-3">
                <div className="aspect-[4/3] bg-[#181E1B] rounded-xl overflow-hidden border border-[#DFDAD0]">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
                {liveScanStatus && (
                  <p className="text-[11px] font-medium text-[#153B2E]">
                    {liveScanStatus}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={captureFromCamera}
                    className="flex-1 py-2.5 px-4 text-xs font-semibold bg-[#153B2E] text-[#F9F7F2] rounded-full cursor-pointer"
                  >
                    Capture &amp; Analyze
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="py-2.5 px-4 text-xs font-medium bg-white border border-[#DFDAD0] text-[#181E1B] rounded-full cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="aspect-[4/3] rounded-xl overflow-hidden border border-[#DFDAD0] bg-[#F7F5EF]">
                  {previewDataUrl ? (
                    <img
                      src={previewDataUrl}
                      alt="Uploaded food package preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ApothecaryImage
                      src={PASSPORT_SCAN_IMAGE}
                      alt="Jar label and QR proof inspection example"
                      category="Label Scan"
                      title="Upload or capture label"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold bg-[#153B2E] hover:bg-[#0F2C22] text-[#F9F7F2] rounded-full transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upload Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={startCamera}
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold bg-white border border-[#DFDAD0] hover:border-[#153B2E] text-[#181E1B] rounded-full transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Use Camera</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Search & Quick Tests */}
          <div className="bg-white border border-[#DFDAD0] rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#331B21]">
              3. Search Brand, Batch, or FSSAI Licence
            </h2>
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-[#5C645E] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="e.g. MTR, Tata Simply Better, Tops GOLD, Wise Wife"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAF8F4] border border-[#E2DDD3] rounded-lg text-[#171D1A] focus:outline-2 focus:outline-[#112E24]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !searchQuery.trim()}
                className="px-4 py-2 text-xs font-semibold bg-[#112E24] text-[#FAF8F4] rounded-lg hover:bg-[#0A2018] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Check
              </button>
            </form>

            {catalogSuggestions.length > 0 && (
              <div className="border border-[#E2DDD3] rounded-xl bg-[#FAF8F4] divide-y divide-[#E2DDD3] max-h-56 overflow-y-auto">
                {catalogSuggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCatalogSuggestions([]);
                      setPreviewDataUrl(null);
                      if (item.barcode) {
                        setBarcodeInput(item.barcode);
                        void runPassportRequest({ barcode: item.barcode });
                      } else {
                        setSearchQuery(item.productName);
                        void runPassportRequest({
                          query: `${item.brandName} ${item.productName}`,
                        });
                      }
                    }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-white flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#171D1A] truncate">
                        {item.brandName} — {item.productName}
                      </p>
                      <p className="text-[11px] text-[#5A625D] truncate">
                        {item.source}
                        {item.barcode ? ` · EAN ${item.barcode}` : ''}
                        {item.priceInr ? ` · ₹${item.priceInr}` : ''}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#112E24] shrink-0">
                      Inspect →
                    </span>
                  </button>
                ))}
              </div>
            )}

            {quickLookups.length > 0 && (
            <div className="pt-3 border-t border-[#DFDAD0] space-y-1.5">
              <p className="text-xs font-medium text-[#5C645E]">
                Instant test lookups (DB + Live API)
              </p>
              {quickLookups.map((sample) => (
                <button
                  key={sample.barcode}
                  type="button"
                  onClick={() => {
                    setBarcodeInput(sample.barcode);
                    setPreviewDataUrl(null);
                    void runPassportRequest({ barcode: sample.barcode });
                  }}
                  className="w-full text-left px-3 py-2 text-xs bg-[#F7F5EF] hover:bg-[#EFECE6] border border-[#DFDAD0] rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="font-medium text-[#181E1B] truncate">
                    {sample.label}
                  </span>
                  <span className="font-mono text-[11px] text-[#153B2E] shrink-0">
                    Inspect →
                  </span>
                </button>
              ))}
            </div>
            )}
          </div>
        </div>

        {/* Right column: Safety Status, Lab Report, Recall History & Alternatives */}
        <div className="lg:col-span-7">
          {loading && (
            <div className="bg-white border border-[#DFDAD0] rounded-2xl p-10 flex flex-col items-center justify-center text-center space-y-3">
              <Loader2
                className="w-7 h-7 text-[#153B2E] animate-spin"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-[#331B21]">
                Querying NABL lab registry, Open Food Facts &amp; recall index…
              </p>
              <p className="text-xs text-[#5C645E]">
                Checking batch purity reports, FSSAI alerts, and safe alternatives.
              </p>
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="bg-white border border-[#B42318]/40 rounded-2xl p-6 space-y-2"
            >
              <p className="text-sm font-semibold text-[#B42318]">
                Passport Lookup Failed
              </p>
              <p className="text-sm text-[#5C645E]">{error}</p>
            </div>
          )}

          {!loading && !error && !result && (
            <div className="bg-white border border-[#DFDAD0] rounded-2xl p-8 sm:p-10 space-y-6">
              <h2 className="font-display text-2xl font-semibold text-[#331B21]">
                Real-Time Safety Dossier
              </h2>
              <p className="text-sm text-[#5C645E] leading-relaxed">
                Enter any barcode (including real Indian retail EAN-13 barcodes
                such as <span className="font-mono">8901042958347</span>),
                upload a jar photo, or pick one of the test lookups on the left.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#DFDAD0] text-xs">
                <div>
                  <span className="font-semibold text-[#331B21] block">
                    Safety Status &amp; Lab Proof
                  </span>
                  <span className="text-[#5C645E]">
                    Matches Supabase NABL reports and live Open Food Facts data.
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#331B21] block">
                    Recall History
                  </span>
                  <span className="text-[#5C645E]">
                    Flags active recalls and live FSSAI enforcement notices.
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#331B21] block">
                    Verified Alternatives
                  </span>
                  <span className="text-[#5C645E]">
                    Recommends lab-cleared batches in the same food category.
                  </span>
                </div>
              </div>
            </div>
          )}

          {!loading && !error && result && (
            <div className="bg-white border border-[#DFDAD0] rounded-2xl overflow-hidden">
              {/* Verdict Header */}
              <div className="px-6 py-5 border-b border-[#DFDAD0] bg-[#F7F5EF] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#5C645E]">
                    {result.extracted.category} · Barcode{' '}
                    <span className="font-mono tabular-nums">
                      {result.extracted.barcode}
                    </span>
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-[#331B21] mt-0.5">
                    {result.extracted.productName}
                  </h2>
                  <p className="text-xs text-[#5C645E] mt-0.5">
                    {result.extracted.brandName}
                  </p>
                </div>
                <VerdictText verdict={result.verdict} className="text-sm" />
              </div>

              <div className="p-6 space-y-6">
                {/* Recall History */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#5C645E]">
                    Recall History ({result.recallHistory.length})
                  </h3>
                  {result.recallHistory.length > 0 ? (
                    result.recallHistory.map((rec) => (
                      <div
                        key={rec.recallId}
                        className="p-4 rounded-xl bg-[#B42318]/8 border border-[#B42318]/30 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#B42318]">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                            {rec.recallId} · {rec.severity} Severity
                          </span>
                          <span className="font-mono tabular-nums">
                            Issued {rec.issuedDate}
                          </span>
                        </div>
                        <p className="text-sm text-[#181E1B]">{rec.reason}</p>
                        <p className="text-[11px] text-[#5C645E]">
                          Authority: {rec.sourceAuthority}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="p-3.5 rounded-xl bg-[#F7F5EF] border border-[#DFDAD0] text-xs text-[#153B2E]">
                      No active or historical recalls recorded for this batch or
                      barcode in the Verifeast registry.
                    </div>
                  )}
                </div>

                {/* Extracted Metadata */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl text-xs">
                  <div>
                    <span className="text-[#5C645E] block">Batch Code</span>
                    <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                      {result.extracted.batchId}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5C645E] block">FSSAI Licence</span>
                    <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                      {result.extracted.fssaiLicense}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5C645E] block">Packed Date</span>
                    <span className="font-mono text-[#181E1B] tabular-nums">
                      {result.extracted.packingDate}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#5C645E] block">Best Before</span>
                    <span className="font-mono text-[#181E1B] tabular-nums">
                      {result.extracted.bestBeforeDate}
                    </span>
                  </div>
                </div>

                {/* Finding Summary */}
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-[#5C645E]">
                    Safety Assessment
                  </h3>
                  <p className="text-sm text-[#181E1B] leading-relaxed">
                    {result.summaryFinding}
                  </p>
                  <p className="text-xs text-[#5C645E]">
                    {result.extracted.confidenceNote}
                  </p>
                </div>

                {/* Matched NABL Lab Report */}
                {result.matchedLabReport && (
                  <div className="border border-[#DFDAD0] rounded-xl overflow-hidden">
                    <div className="px-4 py-3 bg-[#F7F5EF] border-b border-[#DFDAD0] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#331B21]">
                        Lab Report {result.matchedLabReport.reportId} ·{' '}
                        {result.matchedLabReport.nablLab}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onViewLabReport(
                            result.matchedLabReport!,
                            result.alternativeSkus[0]
                          )
                        }
                        className="inline-flex items-center gap-1 font-semibold text-[#153B2E] hover:underline cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Open Full NABL Report</span>
                      </button>
                    </div>
                    <table className="w-full text-left text-xs border-collapse">
                      <tbody className="divide-y divide-[#DFDAD0]">
                        {result.matchedLabReport.keyMetrics.map((m) => (
                          <tr key={m.name}>
                            <td className="py-2.5 px-4 font-medium text-[#181E1B]">
                              {m.name}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums">
                              {m.measured}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-[#5C645E]">
                              Limit: {m.limit}
                            </td>
                            <td className="py-2.5 px-4 font-semibold">
                              <span
                                className={
                                  m.passed ? 'text-[#153B2E]' : 'text-[#B42318]'
                                }
                              >
                                {m.passed ? 'Pass' : 'Fail'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Matching openFDA Official Food Enforcement Recalls */}
                {result.externalRecalls && result.externalRecalls.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#A62117]">
                      Matched openFDA Official Regulatory Recalls ({result.externalRecalls.length})
                    </h3>
                    {result.externalRecalls.map((rec) => (
                      <div
                        key={rec.recallNumber}
                        className="p-4 rounded-xl bg-[#A62117]/6 border border-[#A62117]/30 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#A62117]">
                          <span className="font-mono tabular-nums">
                            {rec.recallNumber} · {rec.classification} ({rec.status})
                          </span>
                          <span className="font-mono tabular-nums">
                            {rec.reportDate}
                          </span>
                        </div>
                        <p className="font-medium text-[#171D1A]">
                          {rec.recallingFirm} — {rec.productDescription}
                        </p>
                        <p className="text-[#5A625D]">{rec.reasonForRecall}</p>
                        {rec.codeInfo && (
                          <p className="font-mono text-[11px] text-[#5A625D]">
                            Affected Lots/Codes: {rec.codeInfo}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Verified Retail Catalog Match */}
                {result.externalCatalogMatch && (
                  <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E2DDD3] space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#2B151B]">
                        Verified Retail Catalog Match
                      </span>
                      {result.externalCatalogMatch.sourceUrl && (
                        <a
                          href={result.externalCatalogMatch.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#112E24] hover:underline"
                        >
                          <span>View Dataset Source</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <span className="text-[#5A625D] block">Brand</span>
                        <span className="font-medium text-[#171D1A]">
                          {result.externalCatalogMatch.brandName}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#5A625D] block">Category</span>
                        <span className="font-medium text-[#171D1A]">
                          {result.externalCatalogMatch.category}
                        </span>
                      </div>
                      {result.externalCatalogMatch.quantity && (
                        <div>
                          <span className="text-[#5A625D] block">Pack Size</span>
                          <span className="font-mono text-[#171D1A]">
                            {result.externalCatalogMatch.quantity}
                          </span>
                        </div>
                      )}
                      {result.externalCatalogMatch.priceInr && (
                        <div>
                          <span className="text-[#5A625D] block">Retail Price</span>
                          <span className="font-mono font-semibold text-[#171D1A] tabular-nums">
                            ₹{result.externalCatalogMatch.priceInr}
                          </span>
                        </div>
                      )}
                    </div>
                    {result.externalCatalogMatch.ingredientsText && (
                      <p className="text-[#5A625D] leading-relaxed">
                        <strong className="text-[#171D1A]">Recorded Ingredients:</strong>{' '}
                        {result.externalCatalogMatch.ingredientsText}
                      </p>
                    )}
                  </div>
                )}

                {/* Live Open Food Facts Retail Metadata */}
                {result.liveProductInfo?.found && (
                  <div className="p-4 rounded-xl bg-[#F7F5EF] border border-[#DFDAD0] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#153B2E] inline-flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                        Live Open Food Facts Product Record
                      </span>
                      {result.liveProductInfo.sourceUrl && (
                        <a
                          href={result.liveProductInfo.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[#153B2E] hover:underline"
                        >
                          <span>Source Record</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {result.liveProductInfo.brands && (
                        <div>
                          <span className="text-[#5C645E] block">Brand</span>
                          <span className="font-medium text-[#181E1B]">
                            {result.liveProductInfo.brands}
                          </span>
                        </div>
                      )}
                      {result.liveProductInfo.nutriScore && (
                        <div>
                          <span className="text-[#5C645E] block">Nutri-Score</span>
                          <span className="font-mono font-semibold text-[#181E1B]">
                            Grade {result.liveProductInfo.nutriScore}
                          </span>
                        </div>
                      )}
                      {result.liveProductInfo.novaGroup && (
                        <div>
                          <span className="text-[#5C645E] block">NOVA Group</span>
                          <span className="font-mono font-semibold text-[#181E1B]">
                            Group {result.liveProductInfo.novaGroup}
                          </span>
                        </div>
                      )}
                    </div>
                    {result.liveProductInfo.ingredientsText && (
                      <p className="text-[#5C645E] leading-relaxed">
                        <strong className="text-[#181E1B]">Ingredients:</strong>{' '}
                        {result.liveProductInfo.ingredientsText}
                      </p>
                    )}
                  </div>
                )}

                {/* AI Ingredient & Adulteration Risk Audit */}
                {result.aiIngredientAudit && (
                  <div className="p-4 rounded-xl bg-white border border-[#DFDAD0] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#331B21]">
                        AI Ingredient &amp; Adulteration Screening
                      </span>
                      <span
                        className={`font-semibold ${
                          result.aiIngredientAudit.riskLevel === 'Elevated'
                            ? 'text-[#B42318]'
                            : result.aiIngredientAudit.riskLevel === 'Moderate'
                            ? 'text-[#C67D38]'
                            : 'text-[#153B2E]'
                        }`}
                      >
                        {result.aiIngredientAudit.riskLevel} Risk
                      </span>
                    </div>
                    <p className="text-[#181E1B] leading-relaxed">
                      {result.aiIngredientAudit.assessmentNote}
                    </p>
                    {result.aiIngredientAudit.flaggedIngredients.length > 0 && (
                      <p className="text-[#5C645E]">
                        <strong className="text-[#331B21]">Flagged additives:</strong>{' '}
                        {result.aiIngredientAudit.flaggedIngredients.join(' · ')}
                      </p>
                    )}
                    {result.aiIngredientAudit.adulterationRisks.length > 0 && (
                      <p className="text-[#5C645E]">
                        <strong className="text-[#331B21]">Category risk vectors:</strong>{' '}
                        {result.aiIngredientAudit.adulterationRisks.join(' · ')}
                      </p>
                    )}
                  </div>
                )}

                {/* Live Gemini Google Search FSSAI Check */}
                {result.liveSafetySummary && (
                  <div className="p-4 rounded-xl bg-[#EFECE6] border border-[#DFDAD0] space-y-2 text-xs">
                    <span className="font-semibold text-[#331B21] block">
                      Live FSSAI &amp; Public Safety Check
                    </span>
                    <p className="text-[#181E1B] leading-relaxed">
                      {result.liveSafetySummary}
                    </p>
                    {result.liveSafetySources &&
                      result.liveSafetySources.length > 0 && (
                        <div className="flex flex-wrap gap-3 pt-1">
                          {result.liveSafetySources.map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#153B2E] hover:underline"
                            >
                              <span>{src.title}</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      )}
                  </div>
                )}

                {/* Save to Pantry */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-[#DFDAD0]">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || savedNotice}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-white border border-[#153B2E] text-[#153B2E] hover:bg-[#F7F5EF] rounded-full transition-colors cursor-pointer disabled:opacity-70"
                  >
                    {savedNotice ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Saved to My Pantry</span>
                      </>
                    ) : (
                      <span>{saving ? 'Saving…' : 'Save Jar to My Pantry'}</span>
                    )}
                  </button>
                </div>

                {/* Alternative Verified Product Recommendations */}
                {result.alternativeSkus.length > 0 && (
                  <div className="pt-4 border-t border-[#DFDAD0] space-y-3">
                    <h3 className="text-xs font-semibold text-[#5C645E]">
                      Verified Safe Alternatives ({result.alternativeSkus[0].category})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {result.alternativeSkus.map((alt) => (
                        <div
                          key={alt.id}
                          className="p-3.5 rounded-xl bg-[#F7F5EF] border border-[#DFDAD0] flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#181E1B] truncate">
                              {alt.shortTitle}
                            </p>
                            <p className="font-mono text-[11px] text-[#5C645E] tabular-nums">
                              Batch {alt.activeBatchId} · ₹
                              {alt.priceInr.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectSku(alt)}
                            className="px-3 py-1.5 text-[11px] font-semibold bg-[#153B2E] text-[#F9F7F2] rounded-full hover:bg-[#0F2C22] whitespace-nowrap cursor-pointer shrink-0"
                          >
                            Lab Proof
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
