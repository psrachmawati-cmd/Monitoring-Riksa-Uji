import { CheckCircle2, AlertTriangle, XCircle, PauseCircle, Clock, FileWarning } from 'lucide-react';
import { DocumentStatus, PipelineStage, STAGE_METADATA } from '../../../shared/types';
import { getDocStatusLabel } from '../../lib/format';

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  compact?: boolean;
}

const TONE_CLASSES: Record<StatusTone, { bg: string; text: string; border: string }> = {
  success: {
    bg: 'bg-[#2E7D5B]/10',
    text: 'text-[#1F5C41]',
    border: 'border-[#2E7D5B]/25',
  },
  warning: {
    bg: 'bg-[#B7791F]/10',
    text: 'text-[#8F5B12]',
    border: 'border-[#B7791F]/25',
  },
  danger: {
    bg: 'bg-[#B42318]/10',
    text: 'text-[#911B12]',
    border: 'border-[#B42318]/25',
  },
  neutral: {
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-300',
  },
  info: {
    bg: 'bg-[#2F80C0]/10',
    text: 'text-[#123B63]',
    border: 'border-[#2F80C0]/25',
  },
};

export function StatusBadge({ tone, label, compact = false }: StatusBadgeProps) {
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
      ? AlertTriangle
      : tone === 'danger'
      ? XCircle
      : tone === 'neutral'
      ? PauseCircle
      : Clock;

  const styles = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-medium whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      } ${styles.bg} ${styles.text} ${styles.border}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function StageStatusBadge({ stage, compact = false }: { stage: PipelineStage; compact?: boolean }) {
  const label = STAGE_METADATA[stage]?.label || stage;
  let tone: StatusTone = 'info';
  if (stage === 'HANDED_OVER' || stage === 'SUKET_ISSUED' || stage === 'PRINTED_BOUND' || stage === 'REPORT_FINAL') {
    tone = 'success';
  } else if (stage === 'ON_HOLD' || stage === 'CANCELLED_NA' || stage === 'NOT_SCHEDULED') {
    tone = 'neutral';
  } else if (stage === 'REPORT_REVIEW') {
    tone = 'warning';
  }
  return <StatusBadge tone={tone} label={label} compact={compact} />;
}

export function AgingStatusBadge({
  status,
  days,
}: {
  status: 'NORMAL' | 'WARNING' | 'OVERDUE' | 'UNCONFIGURED';
  days: number;
}) {
  if (status === 'UNCONFIGURED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 whitespace-nowrap">
        <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />
        <span>SLA belum diatur ({days}h)</span>
      </span>
    );
  }
  const tone: StatusTone = status === 'OVERDUE' ? 'danger' : status === 'WARNING' ? 'warning' : 'success';
  const label =
    status === 'OVERDUE'
      ? `Terlambat · ${days}h`
      : status === 'WARNING'
      ? `Perlu perhatian · ${days}h`
      : `Normal · ${days}h`;
  return <StatusBadge tone={tone} label={label} compact />;
}

export function DocStatusBadge({ status }: { status: DocumentStatus }) {
  const tone: StatusTone =
    status === 'APPROVED' || status === 'FINAL'
      ? 'success'
      : status === 'IN_REVIEW'
      ? 'warning'
      : status === 'REVISION_REQUIRED'
      ? 'danger'
      : 'neutral';
  return <StatusBadge tone={tone} label={getDocStatusLabel(status)} compact />;
}
