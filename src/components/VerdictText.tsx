import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert } from 'lucide-react';
import type { VerdictStatus } from '../types/verifeast';

interface VerdictTextProps {
  verdict: VerdictStatus;
  className?: string;
}

export function VerdictText({ verdict, className = '' }: VerdictTextProps) {
  if (verdict === 'Verified Pass') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-semibold text-[#153B2E] whitespace-nowrap ${className}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Verified Pass</span>
      </span>
    );
  }

  if (verdict === 'Caution') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-semibold text-[#B86E14] whitespace-nowrap ${className}`}
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Caution</span>
      </span>
    );
  }

  if (verdict === 'Failed') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-semibold text-[#B42318] whitespace-nowrap ${className}`}
      >
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Failed Lab Check</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C645E] whitespace-nowrap ${className}`}
    >
      <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Untested</span>
    </span>
  );
}
