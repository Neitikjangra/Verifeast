import { Activity } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  BatchSafetyTrendPoint,
  BatchSafetyTrendResponse,
} from '../types/verifeast';

interface BatchSafetyTrendChartProps {
  skuId: string;
  productName: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: BatchSafetyTrendPoint;
  }>;
}

function SafetyTrendTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-[#FFFFFF] border border-[#E4DFD3] rounded-md p-3 shadow-sm max-w-xs text-xs text-[#181E1B] space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono font-semibold text-[#153B2E] tabular-nums">
          {point.reportId}
        </span>
        <span className="text-[#5C645E]">{point.testedDate}</span>
      </div>
      <p className="font-medium text-[#181E1B] leading-snug">
        {point.productLabel}
      </p>
      <p className="text-[11px] text-[#5C645E]">
        {point.sourceAuthority} · {point.verdict}
      </p>
      <div className="pt-1.5 border-t border-[#E4DFD3] grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums">
        <span className="text-[#5C645E]">Safety Clearance</span>
        <span className="text-right font-semibold text-[#153B2E]">
          {point.safetyScore}%
        </span>
        <span className="text-[#5C645E]">Checks Passed</span>
        <span className="text-right font-semibold text-[#9A5B13]">
          {point.checksPassedPct}%
        </span>
        <span className="text-[#5C645E]">Recall Alerts</span>
        <span
          className={`text-right font-semibold ${
            point.recallAlerts > 0 ? 'text-[#A92B2B]' : 'text-[#153B2E]'
          }`}
        >
          {point.recallAlerts}
        </span>
        {typeof point.novaGroup === 'number' && (
          <>
            <span className="text-[#5C645E]">NOVA Group</span>
            <span className="text-right font-semibold text-[#181E1B]">
              {point.novaGroup}
            </span>
          </>
        )}
        {typeof point.completenessPct === 'number' && (
          <>
            <span className="text-[#5C645E]">Label Data</span>
            <span className="text-right font-semibold text-[#181E1B]">
              {point.completenessPct}%
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function BatchSafetyTrendChart({
  skuId,
  productName,
}: BatchSafetyTrendChartProps) {
  const [data, setData] = useState<BatchSafetyTrendResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(`/api/skus/${encodeURIComponent(skuId)}/safety-trend`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Could not load batch safety trend.');
        }
        return json as BatchSafetyTrendResponse;
      })
      .then((payload) => {
        setData(payload);
        setLoading(false);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setError((err as Error).message || 'Could not load batch safety trend.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [skuId]);

  const points = data?.points ?? [];
  const avgSafety =
    points.length > 0
      ? Math.round(
          points.reduce((sum, p) => sum + p.safetyScore, 0) / points.length
        )
      : null;
  const totalRecalls = points.reduce((sum, p) => sum + p.recallAlerts, 0);

  return (
    <div className="bg-white border border-[#E4DFD3] rounded-md overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E4DFD3] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#153B2E]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#181E1B]">
            Batch Safety Trend
          </h3>
        </div>
        {points.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-[#5C645E] font-mono tabular-nums">
            <span>{points.length} live benchmarks</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#153B2E] font-semibold">
              Avg {avgSafety}%
            </span>
            <span aria-hidden="true">·</span>
            <span>{totalRecalls} recalls</span>
          </div>
        )}
      </div>

      <div className="p-5 space-y-4">
        {loading && (
          <div className="h-[220px] flex items-center justify-center bg-[#F9F7F2] border border-[#E4DFD3] rounded-sm text-xs text-[#5C645E]">
            Loading verified safety records for {productName}…
          </div>
        )}

        {!loading && error && (
          <div className="h-[180px] flex items-center justify-center bg-[#F9F7F2] border border-[#E4DFD3] rounded-sm text-xs text-[#A92B2B] px-4 text-center">
            {error}
          </div>
        )}

        {!loading && !error && points.length === 0 && (
          <div className="h-[180px] flex items-center justify-center bg-[#F9F7F2] border border-[#E4DFD3] rounded-sm text-xs text-[#5C645E] px-4 text-center">
            No historical certified or registry reports available for this SKU yet.
          </div>
        )}

        {!loading && !error && points.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#5C645E]">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-0.5 bg-[#153B2E]"
                    aria-hidden="true"
                  />
                  Safety Clearance (%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-0.5 bg-[#B86E14]"
                    aria-hidden="true"
                  />
                  Checks Passed (%)
                </span>
              </div>
              <span className="font-mono tabular-nums text-[#5C645E]">
                Target: 100% pass · 0 recalls
              </span>
            </div>

            <div className="w-full h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={points}
                  margin={{ top: 10, right: 12, left: -16, bottom: 4 }}
                >
                  <defs>
                    <linearGradient
                      id="verifeastSafetyFill"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor="#153B2E"
                        stopOpacity={0.18}
                      />
                      <stop
                        offset="95%"
                        stopColor="#153B2E"
                        stopOpacity={0.02}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#E4DFD3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="batchLabel"
                    tick={{ fontSize: 10, fill: '#5C645E' }}
                    axisLine={{ stroke: '#E4DFD3' }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    domain={[0, 105]}
                    ticks={[0, 25, 50, 75, 100]}
                    tick={{ fontSize: 10, fill: '#5C645E' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <ReferenceLine
                    y={100}
                    stroke="#153B2E"
                    strokeOpacity={0.22}
                    strokeDasharray="4 4"
                  />
                  <Tooltip content={<SafetyTrendTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="safetyScore"
                    name="Safety Clearance"
                    stroke="#153B2E"
                    strokeWidth={2}
                    fill="url(#verifeastSafetyFill)"
                    dot={{
                      r: 3.5,
                      fill: '#153B2E',
                      stroke: '#FFFFFF',
                      strokeWidth: 1.5,
                    }}
                    activeDot={{ r: 5, fill: '#153B2E' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="checksPassedPct"
                    name="Checks Passed"
                    stroke="#B86E14"
                    strokeWidth={1.75}
                    strokeDasharray="4 3"
                    dot={{
                      r: 3,
                      fill: '#B86E14',
                      stroke: '#FFFFFF',
                      strokeWidth: 1.2,
                    }}
                    activeDot={{ r: 4.5, fill: '#B86E14' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2 border-t border-[#E4DFD3]">
              {points.map((pt) => (
                <div
                  key={pt.reportId}
                  className="bg-[#F9F7F2] border border-[#E4DFD3] rounded-sm px-2.5 py-2 text-[11px]"
                >
                  <p className="font-mono font-semibold text-[#181E1B] truncate tabular-nums">
                    {pt.reportId}
                  </p>
                  <p className="text-[#5C645E] truncate mt-0.5">
                    {pt.isDirectSkuReport
                      ? 'Active SKU'
                      : pt.sourceAuthority.startsWith('HuggingFace') ||
                          pt.sourceAuthority.startsWith('Kaggle')
                        ? 'Retail Registry'
                        : pt.sourceAuthority.split(':')[0]}
                  </p>
                  <div className="flex items-center justify-between mt-1 font-mono tabular-nums">
                    <span
                      className={
                        pt.safetyScore >= 85
                          ? 'text-[#153B2E] font-semibold'
                          : pt.safetyScore >= 60
                            ? 'text-[#9A5B13] font-semibold'
                            : 'text-[#A92B2B] font-semibold'
                      }
                    >
                      {pt.safetyScore}%
                    </span>
                    <span className="text-[#5C645E]">{pt.recallAlerts} rec</span>
                  </div>
                </div>
              ))}
            </div>

            {data?.methodologyNote && (
              <p className="text-[11px] text-[#5C645E] leading-relaxed">
                {data.methodologyNote}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
