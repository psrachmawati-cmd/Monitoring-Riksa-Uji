import { AlertCircle, Inbox, RefreshCw, ShieldAlert } from 'lucide-react';

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center rounded-xl border border-slate-200 bg-white py-12 px-6">
      <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 mb-3">
        <Inbox className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-600 mt-1 max-w-md">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-[#123B63] text-white hover:bg-[#0F3152] transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  title = 'Gagal memuat data',
  message,
  code,
  onRetry,
}: {
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-xl border border-[#B42318]/25 bg-white p-5">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-[#B42318] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-600 mt-1">{message}</p>
          {code && <p className="text-xs font-mono text-slate-400 mt-1">Kode referensi: {code}</p>}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Coba lagi</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function UnauthorizedState({
  message = 'Anda tidak memiliki izin untuk mengakses halaman atau tindakan ini.',
}: {
  message?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center rounded-xl border border-slate-200 bg-white py-14 px-6">
      <div className="w-11 h-11 rounded-lg bg-[#B42318]/10 flex items-center justify-center text-[#B42318] mb-3">
        <ShieldAlert className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-slate-900">Akses Dibatasi</h3>
      <p className="text-xs text-slate-600 mt-1 max-w-md">{message}</p>
    </div>
  );
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border border-slate-200 bg-white p-4 animate-pulse">
          <div className="h-3 w-24 bg-slate-200 rounded" />
          <div className="h-7 w-16 bg-slate-200 rounded mt-3" />
          <div className="h-3 w-32 bg-slate-100 rounded mt-2" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 6 }: { rows?: number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 animate-pulse">
      <div className="h-4 w-48 bg-slate-200 rounded" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 w-full bg-slate-100 rounded" />
      ))}
    </div>
  );
}

export function SkeletonDashboard() {
  return (
    <div className="space-y-5">
      <SkeletonGrid count={6} />
      <SkeletonTable rows={6} />
    </div>
  );
}
