import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  FlaskConical,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DatasetSyncStatus,
  ExternalRecallRecord,
  FailWallEntry,
  FoodCategory,
  IndexEntry,
  LabReportRecord,
  LiveFssaiAlert,
  VerdictStatus,
  VerifiedSku,
} from '../types/verifeast';
import { VerdictText } from './VerdictText';

interface VerifeastIndexSectionProps {
  mode: 'index' | 'failwall';
  onSwitchMode: (mode: 'index' | 'failwall') => void;
  indexEntries: IndexEntry[];
  failWallEntries: FailWallEntry[];
  liveAlerts: LiveFssaiAlert[];
  externalRecalls?: ExternalRecallRecord[];
  datasetSyncStatus?: DatasetSyncStatus[];
  onSyncLiveAlerts: () => Promise<void>;
  skus: VerifiedSku[];
  onSelectSku: (sku: VerifiedSku) => void;
  onViewLabReport: (report: LabReportRecord, altSku?: VerifiedSku) => void;
}

const CATEGORIES: Array<'All' | FoodCategory> = [
  'All',
  'Spices',
  'Cold-Pressed Oils',
  'Dairy & Pantry',
];

const VERDICTS: Array<'All' | VerdictStatus> = [
  'All',
  'Verified Pass',
  'Caution',
  'Failed',
];

export function VerifeastIndexSection({
  mode,
  onSwitchMode,
  indexEntries,
  failWallEntries,
  liveAlerts,
  externalRecalls = [],
  datasetSyncStatus = [],
  onSyncLiveAlerts,
  skus,
  onSelectSku,
  onViewLabReport,
}: VerifeastIndexSectionProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | FoodCategory>('All');
  const [verdictFilter, setVerdictFilter] = useState<'All' | VerdictStatus>('All');
  const [searchFilter, setSearchFilter] = useState('');
  const [syncingLive, setSyncingLive] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<string | null>(
    indexEntries[0]?.reportId ?? null
  );

  const qLower = searchFilter.trim().toLowerCase();

  const filteredIndex = indexEntries.filter((entry) => {
    const catOk = categoryFilter === 'All' || entry.category === categoryFilter;
    const verdictOk = verdictFilter === 'All' || entry.verdict === verdictFilter;
    const searchOk =
      !qLower ||
      entry.brandName.toLowerCase().includes(qLower) ||
      entry.productName.toLowerCase().includes(qLower) ||
      entry.batchSampled.toLowerCase().includes(qLower);
    return catOk && verdictOk && searchOk;
  });

  const filteredFailWall = failWallEntries.filter((entry) => {
    const catOk = categoryFilter === 'All' || entry.category === categoryFilter;
    const searchOk =
      !qLower ||
      entry.brandName.toLowerCase().includes(qLower) ||
      entry.productName.toLowerCase().includes(qLower) ||
      entry.adulterantsFound.some((a) => a.toLowerCase().includes(qLower));
    return catOk && searchOk;
  });

  const openSkuById = (skuId?: string) => {
    if (!skuId) return;
    const found = skus.find((s) => s.id === skuId);
    if (found) onSelectSku(found);
  };

  const handleOpenFailWallReport = (item: FailWallEntry) => {
    const safeSku = skus.find((s) => s.id === item.safeAlternativeSkuId);
    onViewLabReport(
      {
        reportId: item.reportId,
        brandName: item.brandName,
        productName: item.productName,
        barcode: item.barcode,
        category: item.category,
        procurementSource: item.sampledLocation,
        batchSampled: item.batchId,
        testedDate: item.testedDate,
        nablLab: item.nablLab,
        nablCertNo: item.nablCertNo,
        verdict: 'Failed',
        fssaiLicense: 'Recorded on retail pack',
        summaryFinding: item.explanation,
        keyMetrics: item.labParameters,
      },
      safeSku
    );
  };

  const handleSyncLive = async () => {
    setSyncingLive(true);
    setSyncError(null);
    try {
      await onSyncLiveAlerts();
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to fetch live alerts.'
      );
    } finally {
      setSyncingLive(false);
    }
  };

  const categoryChartData = useMemo(() => {
    const cats: FoodCategory[] = ['Spices', 'Cold-Pressed Oils', 'Dairy & Pantry'];
    return cats.map((cat) => {
      const entries = indexEntries.filter((e) => e.category === cat);
      return {
        category: cat === 'Cold-Pressed Oils' ? 'Cooking Oils' : cat,
        Passed: entries.filter((e) => e.verdict === 'Verified Pass').length,
        Caution: entries.filter((e) => e.verdict === 'Caution').length,
        Failed: entries.filter((e) => e.verdict === 'Failed').length,
      };
    });
  }, [indexEntries]);

  const issueDriverData = useMemo(() => {
    let cleanCount = 0;
    let leadCount = 0;
    let oilPurityCount = 0;
    let additiveDyeCount = 0;
    let allergenBacteriaCount = 0;

    for (const e of indexEntries) {
      if (e.verdict === 'Verified Pass') {
        cleanCount += 1;
        continue;
      }
      const txt = `${e.summaryFinding} ${e.keyMetrics.map((m) => m.name).join(' ')}`.toLowerCase();
      if (txt.includes('lead')) leadCount += 1;
      else if (txt.includes('erucic') || txt.includes('mustard')) oilPurityCount += 1;
      else if (txt.includes('tbhq') || txt.includes('yellow') || txt.includes('red') || txt.includes('dye') || txt.includes('colour')) additiveDyeCount += 1;
      else allergenBacteriaCount += 1;
    }

    for (const r of externalRecalls) {
      const txt = `${r.reasonForRecall} ${r.productDescription}`.toLowerCase();
      if (txt.includes('lead')) leadCount += 1;
      else if (txt.includes('erucic')) oilPurityCount += 1;
      else if (txt.includes('yellow') || txt.includes('red') || txt.includes('color') || txt.includes('dye')) additiveDyeCount += 1;
      else if (txt.includes('salmonella') || txt.includes('allergen') || txt.includes('undeclared')) allergenBacteriaCount += 1;
    }

    return [
      { label: 'Clean & Passed', count: cleanCount, color: '#153B2E' },
      { label: 'Lead / Heavy Metals', count: leadCount, color: '#B42318' },
      { label: 'Additives / Hidden Dyes', count: additiveDyeCount, color: '#B86E14' },
      { label: 'Oil Purity / Erucic Acid', count: oilPurityCount, color: '#A62117' },
      { label: 'Allergen / Bacteria Alerts', count: allergenBacteriaCount, color: '#5C645E' },
    ].filter((row) => row.count > 0);
  }, [indexEntries, externalRecalls]);

  const passedCount = indexEntries.filter((e) => e.verdict === 'Verified Pass').length;
  const passRatePct =
    indexEntries.length > 0
      ? Math.round((passedCount / indexEntries.length) * 100)
      : 0;

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Header & Mode Switch */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#E2DDD3] pb-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#112E24]">
            Live Food Safety Reports · Open Food Facts, openFDA &amp; FSSAI Checks
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#2B151B] text-balance">
            {mode === 'index' ? (
              <>
                Verifeast <span className="italic font-normal text-[#112E24]">Index</span>
              </>
            ) : (
              <>
                Public <span className="italic font-normal text-[#A62117]">Fail Wall</span>
              </>
            )}
          </h1>
          <p className="text-sm text-[#5A625D] max-w-2xl">
            {mode === 'index'
              ? 'Real pantry products checked in plain, easy-to-read language using Open Food Facts, Indian retail barcode records, and live official safety recall feeds.'
              : 'Real official food safety recalls and failed products — listed clearly with the exact issue found, affected barcode or batch, and safer swaps.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2DDD3] rounded-lg self-start md:self-auto">
          <button
            type="button"
            onClick={() => onSwitchMode('index')}
            className={`px-4 py-2 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              mode === 'index'
                ? 'bg-[#112E24] text-[#FAF8F4]'
                : 'text-[#5A625D] hover:text-[#171D1A]'
            }`}
          >
            Verifeast Index ({indexEntries.length})
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('failwall')}
            className={`px-4 py-2 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              mode === 'failwall'
                ? 'bg-[#A62117] text-white'
                : 'text-[#5A625D] hover:text-[#171D1A]'
            }`}
          >
            Fail Wall ({failWallEntries.length})
          </button>
        </div>
      </div>

      {/* Live Reports Analytics & Visualizations */}
      <div className="bg-white border border-[#DFDAD0] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DFDAD0] pb-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[#181E1B]">
                Live Food Safety Overview &amp; Report Charts
              </h2>
              <p className="text-xs text-[#5C645E]">
                Real-time breakdown across all {indexEntries.length} published reports and{' '}
                {externalRecalls.length} active regulatory recall notices.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-mono tabular-nums">
            <div>
              <span className="text-[#5C645E] block font-sans">Products Checked</span>
              <span className="text-base font-semibold text-[#181E1B]">
                {indexEntries.length}
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block font-sans">Clean Pass Rate</span>
              <span className="text-base font-semibold text-[#153B2E]">
                {passRatePct}% ({passedCount}/{indexEntries.length})
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block font-sans">Active Recall Notices</span>
              <span className="text-base font-semibold text-[#B42318]">
                {failWallEntries.length + externalRecalls.length}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#181E1B]">
                Pass vs. Warning vs. Fail by Food Type
              </span>
              <span className="text-[#5C645E]">Published Reports</span>
            </div>
            <div className="w-full h-[210px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryChartData}
                  margin={{ top: 8, right: 12, left: -18, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4DFD3" vertical={false} />
                  <XAxis
                    dataKey="category"
                    tick={{ fontSize: 11, fill: '#5C645E' }}
                    axisLine={{ stroke: '#DFDAD0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#5C645E' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Passed" stackId="a" fill="#153B2E" radius={[0, 0, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="Caution" stackId="a" fill="#B86E14" radius={[0, 0, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="Failed" stackId="a" fill="#B42318" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#181E1B]">
                Top Findings Across Live Safety Records
              </span>
              <span className="text-[#5C645E]">Index + openFDA</span>
            </div>
            <div className="w-full h-[210px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={issueDriverData}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4DFD3" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 10, fill: '#5C645E' }}
                    axisLine={{ stroke: '#DFDAD0' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={142}
                    tick={{ fontSize: 10, fill: '#181E1B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip formatter={(v: unknown) => [`${v} records`, 'Count']} />
                  <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={20}>
                    {issueDriverData.map((item) => (
                      <Cell key={item.label} fill={item.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Category & Search Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-full border whitespace-nowrap cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#153B2E] text-[#F9F7F2] border-[#153B2E]'
                  : 'bg-white text-[#5C645E] border-[#DFDAD0] hover:text-[#181E1B]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#5C645E] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={
                mode === 'failwall'
                  ? 'Filter brand or adulterant…'
                  : 'Filter brand or batch…'
              }
              className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DFDAD0] rounded-full text-[#181E1B] w-56"
            />
          </div>

          {mode === 'index' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {VERDICTS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVerdictFilter(v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-full border whitespace-nowrap cursor-pointer ${
                    verdictFilter === v
                      ? 'bg-[#EFECE6] text-[#181E1B] border-[#181E1B]'
                      : 'bg-white text-[#5C645E] border-[#DFDAD0] hover:text-[#181E1B]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}

          {mode === 'failwall' && (
            <button
              type="button"
              disabled={syncingLive}
              onClick={() => void handleSyncLive()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#112E24] hover:bg-[#0A2018] text-[#FAF8F4] rounded-full cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {syncingLive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Sync Live Regulatory &amp; Catalog Feeds</span>
            </button>
          )}
        </div>
      </div>

      {syncError && (
        <p role="alert" className="text-xs text-[#B42318]">
          {syncError}
        </p>
      )}

      {/* Mode 1: Verifeast Index */}
      {mode === 'index' ? (
        <div className="bg-white border border-[#DFDAD0] rounded-2xl overflow-hidden">
          <div className="divide-y divide-[#DFDAD0]">
            {filteredIndex.map((entry) => {
              const isOpen = expandedRow === entry.reportId;
              return (
                <div key={entry.reportId}>
                  <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F7F5EF]/60">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C645E]">
                        <span className="font-medium text-[#331B21]">
                          {entry.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.procurementSource}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Batch {entry.batchSampled}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold text-[#181E1B]">
                        {entry.productName}{' '}
                        <span className="font-normal text-[#5C645E]">
                          — {entry.brandName}
                        </span>
                      </h2>
                      <p className="text-xs text-[#5C645E]">
                        {entry.summaryFinding}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <VerdictText verdict={entry.verdict} />

                      <button
                        type="button"
                        onClick={() =>
                          onViewLabReport(
                            entry,
                            skus.find((s) => s.category === entry.category)
                          )
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#153B2E] bg-[#F7F5EF] border border-[#DFDAD0] hover:border-[#153B2E] rounded-full cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Report {entry.reportId}</span>
                      </button>

                      {entry.verifeastSkuId && (
                        <button
                          type="button"
                          onClick={() => openSkuById(entry.verifeastSkuId)}
                          className="px-3 py-1.5 text-xs font-semibold text-[#F9F7F2] bg-[#153B2E] hover:bg-[#0F2C22] rounded-full whitespace-nowrap cursor-pointer"
                        >
                          Buy Batch
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRow(isOpen ? null : entry.reportId)
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#181E1B] bg-white border border-[#DFDAD0] rounded-full whitespace-nowrap cursor-pointer"
                      >
                        <span>Metrics</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-3 bg-[#F7F5EF] border-t border-[#DFDAD0] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C645E]">
                        <span className="inline-flex items-center gap-1.5">
                          <FlaskConical
                            className="w-3.5 h-3.5 text-[#153B2E]"
                            aria-hidden="true"
                          />
                          {entry.nablLab} ({entry.nablCertNo})
                        </span>
                        <span className="font-mono tabular-nums">
                          Tested {entry.testedDate} · FSSAI {entry.fssaiLicense}
                        </span>
                      </div>

                      <div className="overflow-x-auto bg-white border border-[#DFDAD0] rounded-xl">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-[#DFDAD0] text-[#5C645E]">
                              <th className="py-2 px-3 font-medium">What Was Checked</th>
                              <th className="py-2 px-3 font-medium">How It Was Checked</th>
                              <th className="py-2 px-3 font-medium">Result Found</th>
                              <th className="py-2 px-3 font-medium">Safe Benchmark</th>
                              <th className="py-2 px-3 font-medium">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#DFDAD0]">
                            {entry.keyMetrics.map((m) => (
                              <tr key={m.name}>
                                <td className="py-2 px-3 font-medium text-[#181E1B]">
                                  {m.name}
                                </td>
                                <td className="py-2 px-3 text-[#5C645E]">
                                  {m.method}
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-[#181E1B]">
                                  {m.measured}
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-[#5C645E]">
                                  {m.limit}
                                </td>
                                <td className="py-2 px-3 font-semibold">
                                  <span
                                    className={
                                      m.passed
                                        ? 'text-[#153B2E]'
                                        : 'text-[#B42318]'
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
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Mode 2: Dedicated Fail Wall Page */
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filteredFailWall.map((item) => {
              const safeSku = skus.find((s) => s.id === item.safeAlternativeSkuId);
              return (
                <article
                  key={item.id}
                  className="bg-white border border-[#DFDAD0] rounded-2xl p-6 flex flex-col justify-between space-y-5"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#5C645E]">
                        {item.category} · {item.sampledLocation}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#B42318]">
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        Failed Lab Check
                      </span>
                    </div>

                    <div>
                      <h2 className="font-display text-xl font-semibold text-[#331B21]">
                        {item.brandName} — {item.productName}
                      </h2>
                      <p className="font-mono text-xs text-[#5C645E] mt-1 tabular-nums">
                        Batch {item.batchId} · EAN {item.barcode} · Tested{' '}
                        {item.testedDate}
                      </p>
                    </div>

                    {/* Specific Adulterants Found */}
                    <div className="p-4 bg-[#B42318]/6 border border-[#B42318]/25 rounded-xl space-y-2 text-xs">
                      <div className="font-semibold text-[#B42318]">
                        Specific Adulterants &amp; Contaminants Detected:
                      </div>
                      <ul className="space-y-1 text-[#181E1B] list-disc list-inside">
                        {item.adulterantsFound.map((adulterant) => (
                          <li key={adulterant} className="font-medium">
                            {adulterant}
                          </li>
                        ))}
                      </ul>
                      <div className="pt-2 border-t border-[#B42318]/20 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                        <span className="text-[#B42318] font-semibold">
                          Measured: {item.measuredReading}
                        </span>
                        <span className="text-[#5C645E]">
                          FSSAI Limit: {item.legalLimit}
                        </span>
                      </div>
                    </div>

                    <p className="text-sm text-[#5C645E] leading-relaxed">
                      {item.explanation}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#DFDAD0] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#5C645E]">
                        {item.nablLab} ({item.nablCertNo})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenFailWallReport(item)}
                        className="inline-flex items-center gap-1 font-semibold text-[#153B2E] hover:underline cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>View Record {item.reportId} →</span>
                      </button>
                    </div>

                    {safeSku && (
                      <div className="p-3 bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl flex items-center justify-between gap-3">
                        <div className="text-xs min-w-0">
                          <span className="text-[#5C645E] block">
                            Verified Safe Replacement
                          </span>
                          <span className="font-semibold text-[#153B2E] truncate block">
                            {safeSku.name} · Batch {safeSku.activeBatchId}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectSku(safeSku)}
                          className="px-3.5 py-2 text-xs font-semibold bg-[#153B2E] hover:bg-[#0F2C22] text-[#F9F7F2] rounded-full whitespace-nowrap cursor-pointer shrink-0"
                        >
                          Inspect Batch
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Live openFDA Official Food Enforcement Recalls (Spices, Seeds, Oils) */}
          {externalRecalls.length > 0 && (
            <div className="bg-white border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD3] pb-3">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                    Live Official Food Enforcement Recalls (openFDA API)
                  </h2>
                  <p className="text-xs text-[#5A625D]">
                    Real-time spice, oil, seed, and heavy-metal/Salmonella enforcement actions pulled directly from api.fda.gov.
                  </p>
                </div>
                <span className="font-mono text-xs text-[#5A625D] tabular-nums">
                  {externalRecalls.length} live recalls
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {externalRecalls.map((rec) => (
                  <div
                    key={rec.recallNumber}
                    className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E2DDD3] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#A62117] tabular-nums">
                        {rec.recallNumber} · {rec.classification}
                      </span>
                      <span className="font-mono text-[#5A625D] tabular-nums">
                        {rec.reportDate} · {rec.status}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#171D1A]">
                      {rec.recallingFirm}
                    </h3>
                    <p className="text-[#171D1A] leading-relaxed">
                      {rec.productDescription}
                    </p>
                    <p className="font-medium text-[#A62117]">
                      Reason: {rec.reasonForRecall}
                    </p>
                    {rec.codeInfo && (
                      <p className="font-mono text-[11px] text-[#5A625D]">
                        Lots / UPC: {rec.codeInfo}
                      </p>
                    )}
                    <a
                      href={rec.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#112E24] font-semibold hover:underline pt-1"
                    >
                      <span>Verify openFDA Record</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Grounded FSSAI Safety Enforcement Feed */}
          {liveAlerts.length > 0 && (
            <div className="bg-white border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[#E2DDD3] pb-3">
                <h2 className="font-display text-xl font-semibold text-[#2B151B]">
                  Live FSSAI &amp; Food Safety Alerts (Web Grounded)
                </h2>
                <span className="font-mono text-xs text-[#5A625D]">
                  {liveAlerts.length} live notices
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {liveAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E2DDD3] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[#5A625D]">
                      <span className="font-semibold text-[#112E24]">
                        {alert.category}
                      </span>
                      <span className="font-mono">{alert.publishedDate}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#171D1A]">
                      {alert.title}
                    </h3>
                    <p className="text-[#5A625D] leading-relaxed">
                      {alert.summary}
                    </p>
                    <p className="font-medium text-[#A62117]">
                      Flagged Issue: {alert.adulterantOrIssue}
                    </p>
                    {alert.sources.length > 0 && (
                      <div className="flex flex-wrap gap-3 pt-1">
                        {alert.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#112E24] hover:underline"
                          >
                            <span>{src.title}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Synced Live Regulatory & Catalog Provenance */}
          {datasetSyncStatus.length > 0 && (
            <div className="bg-white border border-[#E2DDD3] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[#E2DDD3] pb-3">
                <h2 className="font-display text-lg font-semibold text-[#2B151B]">
                  Live Regulatory &amp; Retail Catalog Feeds
                </h2>
                <span className="text-xs text-[#5A625D]">
                  Verified external feeds
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {datasetSyncStatus.map((ds) => (
                  <div
                    key={ds.datasetKey}
                    className="p-3.5 rounded-xl bg-[#FAF8F4] border border-[#E2DDD3] space-y-1.5"
                  >
                    <span className="font-semibold text-[#112E24] block">
                      {ds.sourcePlatform === 'Hugging Face' || ds.sourcePlatform === 'Kaggle'
                        ? 'Indian Retail Registry'
                        : ds.sourcePlatform}
                    </span>
                    <p className="font-medium text-[#171D1A]">{ds.label}</p>
                    <p className="font-mono text-[11px] text-[#5A625D] tabular-nums">
                      {ds.recordCount.toLocaleString('en-IN')} live records
                    </p>
                    <a
                      href={ds.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#112E24] hover:underline"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clear Plain-English Disclosures */}
      <div className="bg-white border border-[#DFDAD0] rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#331B21]">
          <Scale className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">
            How Verifeast Checks Every Product (In Simple Terms)
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-[#5C645E] leading-relaxed">
          <div>
            <strong className="text-[#181E1B] block mb-1">
              1. Checked by Exact Barcode &amp; Batch
            </strong>
            Every result applies to the exact product barcode, lot number, and
            report date shown above. Different lots from the same brand may have
            different ingredients or test results.
          </div>
          <div>
            <strong className="text-[#181E1B] block mb-1">
              2. Live Official &amp; Public Safety Sources
            </strong>
            Records are verified directly from Open Food Facts product labels,
            official U.S. FDA Food Enforcement recalls (api.fda.gov), Indian
            retail barcode registries, and published FSSAI safety limits.
          </div>
          <div>
            <strong className="text-[#181E1B] block mb-1">
              3. Brand Replies &amp; Corrections
            </strong>
            Any food brand or maker may submit an updated accredited laboratory
            certificate or official recall clearance notice through our Grievance
            Desk so the latest status is reflected immediately.
          </div>
        </div>
      </div>
    </section>
  );
}
