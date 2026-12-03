import {
  Activity,
  CheckCircle2,
  ExternalLink,
  FileText,
  Info,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  LabReportRecord,
  LiveReportChartMetric,
  LiveReportTelemetry,
  VerifiedSku,
} from '../types/verifeast';
import { BatchQrCode } from './BatchQrCode';
import { BatchSafetyTrendChart } from './BatchSafetyTrendChart';
import { VerdictText } from './VerdictText';

interface LabReportModalProps {
  report: LabReportRecord | null;
  alternativeSku?: VerifiedSku;
  onClose: () => void;
  onSelectSku?: (sku: VerifiedSku) => void;
}

function MetricTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: LiveReportChartMetric }>;
}) {
  if (!active || !payload || !payload[0]?.payload) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-white border border-[#DFDAD0] rounded-md p-2.5 shadow-sm text-xs max-w-[220px] space-y-1">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-[#181E1B]">{item.metric}</span>
        <span className="font-mono font-semibold text-[#153B2E] tabular-nums">
          {item.score}%
        </span>
      </div>
      <p className="text-[11px] text-[#5C645E] leading-snug">{item.detail}</p>
    </div>
  );
}

export function LabReportModal({
  report,
  alternativeSku,
  onClose,
  onSelectSku,
}: LabReportModalProps) {
  const [liveData, setLiveData] = useState<LiveReportTelemetry | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);

  useEffect(() => {
    if (!report) {
      setLiveData(null);
      return;
    }
    const controller = new AbortController();
    setLoadingLive(true);
    setLiveData(null);

    fetch(`/api/reports/${encodeURIComponent(report.reportId)}/live`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json) setLiveData(json as LiveReportTelemetry);
      })
      .catch(() => {
        // Non-blocking: report modal renders stored registry metrics if offline
      })
      .finally(() => {
        setLoadingLive(false);
      });

    return () => controller.abort();
  }, [report]);

  if (!report) return null;

  const fallbackBreakdown: LiveReportChartMetric[] = [
    {
      metric: 'Checks Passed',
      score: Math.round(
        (report.keyMetrics.filter((m) => m.passed).length /
          Math.max(1, report.keyMetrics.length)) *
          100
      ),
      benchmark: 100,
      detail: `${report.keyMetrics.filter((m) => m.passed).length} of ${
        report.keyMetrics.length
      } listed checks passed`,
    },
    {
      metric: 'Safety Rating',
      score:
        report.verdict === 'Verified Pass'
          ? 100
          : report.verdict === 'Caution'
            ? 65
            : 15,
      benchmark: 100,
      detail: `Current status: ${report.verdict}`,
    },
  ];

  const chartData = liveData?.chartBreakdown ?? fallbackBreakdown;
  const nutriments = liveData?.offRecord?.nutriments ?? [];
  const qrVerifyCode = report.verifeastSkuId
    ? report.batchSampled || report.reportId
    : report.reportId;

  const displayTestedDate =
    liveData?.offRecord?.lastModifiedDate ||
    liveData?.fdaRecord?.reportDate ||
    report.testedDate;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181E1B]/55 backdrop-blur-xs p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lab-report-modal-title"
    >
      <div className="bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl max-w-4xl w-full max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 px-6 py-4 bg-[#F7F5EF] border-b border-[#DFDAD0] flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-xs text-[#5C645E]">
            <FileText className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
            <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
              Report {report.reportId}
            </span>
            <span aria-hidden="true">·</span>
            <VerdictText verdict={report.verdict} />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lab report"
            className="p-2 bg-white border border-[#DFDAD0] rounded-md text-[#5C645E] hover:text-[#181E1B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-[#5C645E]">
                {report.category} · {report.procurementSource}
              </p>
              <h2
                id="lab-report-modal-title"
                className="font-display text-2xl sm:text-3xl font-semibold text-[#331B21]"
              >
                {report.productName}
              </h2>
              <p className="text-sm text-[#5C645E]">{report.brandName}</p>
            </div>
            <BatchQrCode
              hash={`VF-REP-${report.reportId}-${report.batchSampled}`}
              verifyCode={qrVerifyCode}
              size={84}
              showLink
              linkLabel={
                report.verifeastSkuId
                  ? 'Open Product Directly →'
                  : 'Open Verify Record →'
              }
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-white border border-[#DFDAD0] rounded-lg text-xs">
            <div>
              <span className="text-[#5C645E] block">Batch / Lot Code</span>
              <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                {report.batchSampled}
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Barcode (EAN / UPC)</span>
              <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                {report.barcode}
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Checked By</span>
              <span className="font-medium text-[#181E1B]">
                {report.nablLab} ({report.nablCertNo})
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Last Verified Date</span>
              <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                {displayTestedDate}
              </span>
            </div>
          </div>

          {/* Plain-English Kitchen Summary */}
          <div
            className={`p-4 rounded-lg border space-y-2 ${
              report.verdict === 'Failed'
                ? 'bg-[#B42318]/6 border-[#B42318]/25'
                : report.verdict === 'Caution'
                  ? 'bg-[#B86E14]/8 border-[#B86E14]/30'
                  : 'bg-white border-[#DFDAD0]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#181E1B]">
                <Info className="w-3.5 h-3.5 text-[#153B2E]" aria-hidden="true" />
                In Simple Words: What This Report Means For You
              </span>
              {loadingLive && (
                <span className="text-[11px] text-[#5C645E]">
                  Checking live records…
                </span>
              )}
            </div>
            <p className="text-sm text-[#181E1B] leading-relaxed">
              {liveData?.plainEnglishSummary || report.summaryFinding}
            </p>
            {liveData?.whatItMeansForYou && (
              <p className="text-xs text-[#5C645E] leading-relaxed pt-1 border-t border-[#DFDAD0]">
                <strong className="text-[#181E1B]">What to do:</strong>{' '}
                {liveData.whatItMeansForYou}
              </p>
            )}
          </div>

          {/* Live Data Charts inside Report */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-[#DFDAD0] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
                  <h3 className="text-xs font-semibold text-[#181E1B]">
                    Live Safety &amp; Label Score Breakdown (%)
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-[#5C645E]">
                  100% = Ideal
                </span>
              </div>
              <div className="w-full h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -18, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#E4DFD3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="metric"
                      tick={{ fontSize: 10, fill: '#5C645E' }}
                      axisLine={{ stroke: '#E4DFD3' }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fontSize: 10, fill: '#5C645E' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip content={<MetricTooltip />} />
                    <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={38}>
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.metric}
                          fill={
                            entry.score >= 80
                              ? '#153B2E'
                              : entry.score >= 50
                                ? '#B86E14'
                                : '#B42318'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-[#5C645E]">
                Higher bars mean cleaner ingredients, complete pack info, and no safety warnings.
              </p>
            </div>

            {nutriments.length > 0 ? (
              <div className="bg-white border border-[#DFDAD0] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#181E1B]">
                    Live Pack Nutrition (grams per 100g / 100ml)
                  </h3>
                  <span className="font-mono text-[11px] text-[#5C645E]">
                    Open Food Facts
                  </span>
                </div>
                <div className="w-full h-[210px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={nutriments}
                      margin={{ top: 8, right: 12, left: -14, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#E4DFD3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: '#5C645E' }}
                        axisLine={{ stroke: '#E4DFD3' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 10, fill: '#5C645E' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}g`}
                      />
                      <Tooltip
                        formatter={(value: unknown) => [`${value} g`, 'Per 100g']}
                      />
                      <Bar
                        dataKey="valuePer100g"
                        fill="#B86E14"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-[#5C645E]">
                  Pulled in real time from the declared nutrition table for barcode {report.barcode}.
                </p>
              </div>
            ) : liveData?.fdaRecord ? (
              <div className="bg-white border border-[#DFDAD0] rounded-lg p-4 flex flex-col justify-between space-y-3 text-xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#B42318]">
                      Live Official openFDA Recall Details
                    </span>
                    <span className="font-mono text-[11px] text-[#5C645E]">
                      {liveData.fdaRecord.recallNumber}
                    </span>
                  </div>
                  <p className="text-[#181E1B] leading-relaxed">
                    <strong>Firm:</strong> {liveData.fdaRecord.recallingFirm}
                  </p>
                  <p className="text-[#181E1B] leading-relaxed">
                    <strong>Status:</strong> {liveData.fdaRecord.classification} ·{' '}
                    {liveData.fdaRecord.status} (Issued {liveData.fdaRecord.reportDate})
                  </p>
                  {liveData.fdaRecord.codeInfo && (
                    <p className="font-mono text-[11px] text-[#5C645E]">
                      Affected Lots: {liveData.fdaRecord.codeInfo}
                    </p>
                  )}
                  {liveData.fdaRecord.distributionPattern && (
                    <p className="text-[11px] text-[#5C645E]">
                      Distribution: {liveData.fdaRecord.distributionPattern}
                    </p>
                  )}
                </div>
                <a
                  href={liveData.fdaRecord.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#153B2E] font-semibold hover:underline"
                >
                  <span>Verify live on api.fda.gov</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            ) : (
              <div className="bg-white border border-[#DFDAD0] rounded-lg p-4 flex flex-col justify-between space-y-2 text-xs">
                <div className="space-y-1.5">
                  <h3 className="font-semibold text-[#181E1B]">
                    Verified Safety &amp; Label Summary
                  </h3>
                  <p className="text-[#5C645E] leading-relaxed">
                    {liveData?.offRecord?.ingredientsText
                      ? `Declared ingredients on live pack record: ${liveData.offRecord.ingredientsText}.`
                      : `Verified against global safety enforcement records and Indian retail barcode tables for ${report.barcode}.`}
                  </p>
                </div>
                {liveData?.offRecord?.sourceUrl && (
                  <a
                    href={liveData.offRecord.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#153B2E] font-semibold hover:underline"
                  >
                    <span>Inspect live Open Food Facts entry</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Live Pack Ingredients & Processing Classification (when available) */}
          {liveData?.offRecord?.found && (
            <div className="p-4 bg-white border border-[#DFDAD0] rounded-lg space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#181E1B]">
                  Live Open Food Facts Product Snapshot
                </span>
                <a
                  href={liveData.offRecord.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#153B2E] hover:underline"
                >
                  <span>View source page</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[#5C645E]">
                {typeof liveData.offRecord.novaGroup === 'number' && (
                  <span>
                    Processing Level:{' '}
                    <strong className="text-[#181E1B]">NOVA {liveData.offRecord.novaGroup}</strong>
                    {liveData.offRecord.novaGroup === 1
                      ? ' (Whole natural food — best)'
                      : liveData.offRecord.novaGroup === 2
                        ? ' (Pure cooking oil or staple)'
                        : liveData.offRecord.novaGroup === 3
                          ? ' (Minimally processed food)'
                          : ' (Ultra-processed — check additives)'}
                  </span>
                )}
                {liveData.offRecord.nutriScore && (
                  <span>
                    Nutrition Grade:{' '}
                    <strong className="text-[#181E1B]">{liveData.offRecord.nutriScore}</strong>
                    {liveData.offRecord.nutriScore === 'A' || liveData.offRecord.nutriScore === 'B'
                      ? ' (Strong nutritional profile)'
                      : liveData.offRecord.nutriScore === 'C'
                        ? ' (Moderate nutritional profile)'
                        : ''}
                  </span>
                )}
                {typeof liveData.offRecord.completenessPct === 'number' && (
                  <span className="tabular-nums">
                    Pack Info Complete: <strong className="text-[#181E1B]">{liveData.offRecord.completenessPct}%</strong>
                  </span>
                )}
                {typeof liveData.offRecord.rev === 'number' && (
                  <span className="font-mono tabular-nums">
                    Live Record Updates: {liveData.offRecord.rev}
                  </span>
                )}
              </div>
              {liveData.offRecord.ingredientsText && (
                <p className="text-[#181E1B] leading-relaxed">
                  <strong>Ingredients printed on pack:</strong>{' '}
                  {liveData.offRecord.ingredientsText}
                </p>
              )}
              {liveData.offRecord.additivesTags &&
                liveData.offRecord.additivesTags.length > 0 && (
                  <p className="text-[#B42318] font-medium">
                    Additives listed: {liveData.offRecord.additivesTags.join(', ')}
                  </p>
                )}
            </div>
          )}

          {/* Detailed Check Table */}
          <div className="bg-white border border-[#DFDAD0] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DFDAD0] bg-[#EFECE6]/50 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#181E1B]">
                Safety &amp; Purity Checks Explained
              </span>
              <span className="font-mono text-[#5C645E] tabular-nums">
                FSSAI {report.fssaiLicense}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DFDAD0] text-[#5C645E]">
                    <th className="py-2.5 px-4 font-medium">What Was Checked</th>
                    <th className="py-2.5 px-4 font-medium">How It Was Checked</th>
                    <th className="py-2.5 px-4 font-medium">Result Found</th>
                    <th className="py-2.5 px-4 font-medium">Safe Benchmark</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFDAD0]">
                  {report.keyMetrics.map((m) => (
                    <tr key={m.name}>
                      <td className="py-2.5 px-4 font-medium text-[#181E1B]">
                        {m.name}
                      </td>
                      <td className="py-2.5 px-4 text-[#5C645E]">{m.method}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#181E1B]">
                        {m.measured}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#5C645E]">
                        {m.limit}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        {m.passed ? (
                          <span className="inline-flex items-center gap-1 text-[#153B2E]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#B42318]">
                            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                            Fail
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {report.verifeastSkuId && (
            <BatchSafetyTrendChart
              skuId={report.verifeastSkuId}
              productName={report.productName}
            />
          )}

          <div className="p-4 bg-[#EFECE6] border border-[#DFDAD0] rounded-lg text-xs text-[#5C645E] leading-relaxed">
            <strong className="text-[#331B21]">What This Report Covers:</strong>{' '}
            These results match batch{' '}
            <span className="font-mono">{report.batchSampled}</span> (barcode{' '}
            <span className="font-mono">{report.barcode}</span>) checked against{' '}
            {report.nablLab}. Every check follows official FSSAI, Open Food Facts, and openFDA recall rules. Brands can submit updated test documents or recall clearances anytime.
          </div>

          {alternativeSku && onSelectSku && (
            <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs">
                <span className="text-[#5C645E] block">
                  Verified Safe Option in {alternativeSku.category}
                </span>
                <span className="font-semibold text-[#153B2E]">
                  {alternativeSku.name} · Batch {alternativeSku.activeBatchId}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectSku(alternativeSku);
                }}
                className="px-4 py-2 text-xs font-semibold bg-[#153B2E] hover:bg-[#0F2C22] text-[#F9F7F2] rounded-full cursor-pointer"
              >
                Open Safe Product →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
