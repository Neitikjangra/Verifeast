import { CheckCircle2, FileText, ShieldAlert, X } from 'lucide-react';
import type { LabReportRecord, VerifiedSku } from '../types/verifeast';
import { BatchQrCode } from './BatchQrCode';
import { VerdictText } from './VerdictText';

interface LabReportModalProps {
  report: LabReportRecord | null;
  alternativeSku?: VerifiedSku;
  onClose: () => void;
  onSelectSku?: (sku: VerifiedSku) => void;
}

export function LabReportModal({
  report,
  alternativeSku,
  onClose,
  onSelectSku,
}: LabReportModalProps) {
  if (!report) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181E1B]/55 backdrop-blur-xs p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lab-report-modal-title"
    >
      <div className="bg-[#F7F5EF] border border-[#DFDAD0] rounded-xl max-w-3xl w-full max-h-[92vh] overflow-y-auto">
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
              verifyCode={report.reportId}
              size={80}
              showLink
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-white border border-[#DFDAD0] rounded-lg text-xs">
            <div>
              <span className="text-[#5C645E] block">Batch Sampled</span>
              <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                {report.batchSampled}
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Barcode (EAN)</span>
              <span className="font-mono font-semibold text-[#181E1B] tabular-nums">
                {report.barcode}
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Issuing Authority / Lab</span>
              <span className="font-medium text-[#181E1B]">
                {report.nablLab} ({report.nablCertNo})
              </span>
            </div>
            <div>
              <span className="text-[#5C645E] block">Date Tested</span>
              <span className="font-mono font-medium text-[#181E1B] tabular-nums">
                {report.testedDate}
              </span>
            </div>
          </div>

          <div className="p-4 bg-white border border-[#DFDAD0] rounded-lg space-y-1">
            <span className="text-xs font-semibold text-[#5C645E] block">
              Laboratory Summary Finding
            </span>
            <p className="text-sm text-[#181E1B] leading-relaxed">
              {report.summaryFinding}
            </p>
          </div>

          <div className="bg-white border border-[#DFDAD0] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DFDAD0] bg-[#EFECE6]/50 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#181E1B]">
                Analytical &amp; Regulatory Verification Metrics
              </span>
              <span className="font-mono text-[#5C645E] tabular-nums">
                FSSAI {report.fssaiLicense}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DFDAD0] text-[#5C645E]">
                    <th className="py-2.5 px-4 font-medium">Parameter</th>
                    <th className="py-2.5 px-4 font-medium">Method</th>
                    <th className="py-2.5 px-4 font-medium">Measured</th>
                    <th className="py-2.5 px-4 font-medium">FSSAI / Standard Limit</th>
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

          <div className="p-4 bg-[#EFECE6] border border-[#DFDAD0] rounded-lg text-xs text-[#5C645E] leading-relaxed">
            <strong className="text-[#331B21]">Legal &amp; Scope Disclosure:</strong>{' '}
            Results above apply strictly to batch <span className="font-mono">{report.batchSampled}</span>{' '}
            procured from {report.procurementSource} and tested by {report.nablLab}. Producers may submit a
            sealed counter-sample for independent re-testing under Verifeast&apos;s Right-of-Reply protocol.
          </div>

          {alternativeSku && onSelectSku && (
            <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs">
                <span className="text-[#5C645E] block">
                  Verified Safe Alternative in {alternativeSku.category}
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
                Inspect Safe Alternative →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
