import { ArrowUpRight } from 'lucide-react';

interface KpiCardProps {
  label: string;
  value: string | number;
  denominator?: string;
  subtext?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  onClick?: () => void;
  actionLabel?: string;
}

export function KpiCard({
  label,
  value,
  denominator,
  subtext,
  tone = 'default',
  onClick,
  actionLabel,
}: KpiCardProps) {
  const valueColor =
    tone === 'success'
      ? 'text-[#1F5C41]'
      : tone === 'warning'
      ? 'text-[#8F5B12]'
      : tone === 'danger'
      ? 'text-[#911B12]'
      : 'text-[#123B63]';

  const Container = onClick ? 'button' : 'div';
  return (
    <Container
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full h-full flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition-colors ${
        onClick ? 'hover:border-[#2F80C0] hover:bg-slate-50/70 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#2F80C0]' : ''
      }`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium text-slate-600">{label}</p>
          {onClick && (
            <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className={`font-display text-2xl font-semibold tracking-tight tabular-nums ${valueColor}`}>
            {value}
          </span>
          {denominator && (
            <span className="text-xs font-mono text-slate-500 tabular-nums">{denominator}</span>
          )}
        </div>
        {subtext && <p className="mt-1.5 text-xs text-slate-500">{subtext}</p>}
      </div>
      {onClick && actionLabel && (
        <p className="mt-2.5 text-xs font-medium text-[#176B87]">{actionLabel}</p>
      )}
    </Container>
  );
}
