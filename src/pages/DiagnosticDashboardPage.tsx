import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  RefreshCw,
  ShieldAlert,
  Sliders,
  XCircle,
} from 'lucide-react';
import {
  DiagnosticAlertRecord,
  DiagnosticsResponse,
  LINEAR_STAGES,
  REASON_CODES,
  ReasonCode,
  STAGE_METADATA,
} from '../../shared/types';
import { apiRequest } from '../lib/api';
import { formatPercent, formatWibDate, formatWibDateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { GlobalFilterBar } from '../components/ui/GlobalFilterBar';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ErrorState, SkeletonDashboard } from '../components/ui/States';
import { Modal } from '../components/ui/Overlay';

export function DiagnosticDashboardPage({
  filters,
  onUpdateFilters,
  onResetFilters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onUpdateFilters: (patch: Partial<GlobalFilters>) => void;
  onResetFilters: () => void;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  // Alert inbox filters & resolution modal
  const [alertStatusFilter, setAlertStatusFilter] = useState<'ALL' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'>('OPEN');
  const [alertCatFilter, setAlertCatFilter] = useState<string>('ALL');
  const [activeAlert, setActiveAlert] = useState<DiagnosticAlertRecord | null>(null);
  const [alertAction, setAlertAction] = useState<'ACKNOWLEDGE' | 'RESOLVE'>('ACKNOWLEDGE');
  const [reasonCode, setReasonCode] = useState<ReasonCode>('R01');
  const [reasonNote, setReasonNote] = useState('');
  const [submittingAlert, setSubmittingAlert] = useState(false);

  // What-If Simulator state
  const [velocityMultiplier, setVelocityMultiplier] = useState<number>(1.0);
  const [extraWeeklyPoints, setExtraWeeklyPoints] = useState<number>(0);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('year', String(filters.year));
      if (filters.bidang.length) qs.set('bidang', filters.bidang.join(','));
      if (filters.area.length) qs.set('area', filters.area.join(','));
      if (filters.equipmentTypeId.length) qs.set('equipmentTypeId', filters.equipmentTypeId.join(','));
      if (filters.search) qs.set('search', filters.search);
      const res = await apiRequest<DiagnosticsResponse>(`/api/diagnostics/summary?${qs.toString()}`);
      setDiag(res.data);
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : 'Gagal memuat diagnostik.' });
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const handleEvaluateRules = async () => {
    setEvaluating(true);
    try {
      const res = await apiRequest<{ totalAlerts: number; openAlerts: number }>('/api/diagnostics/evaluate', {
        method: 'POST',
        body: JSON.stringify({ year: filters.year }),
      });
      pushToast({
        type: 'success',
        title: 'Evaluasi 32 aturan diagnostik selesai',
        message: `${res.data.openAlerts} alert aktif dari ${res.data.totalAlerts} catatan evaluasi.`,
      });
      await loadDiagnostics();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengevaluasi aturan', message: err instanceof Error ? err.message : '' });
    } finally {
      setEvaluating(false);
    }
  };

  const openAlertModal = (alert: DiagnosticAlertRecord, action: 'ACKNOWLEDGE' | 'RESOLVE') => {
    setActiveAlert(alert);
    setAlertAction(action);
    setReasonCode(alert.reasonCode || 'R01');
    setReasonNote(alert.reasonNote || '');
  };

  const handleSubmitAlertAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAlert) return;
    setSubmittingAlert(true);
    try {
      await apiRequest(`/api/diagnostics/alerts/${activeAlert.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: alertAction,
          reasonCode,
          reasonNote,
        }),
      });
      pushToast({
        type: 'success',
        title: alertAction === 'RESOLVE' ? 'Alert diselesaikan' : 'Alert ditandai ACKNOWLEDGED',
      });
      setActiveAlert(null);
      await loadDiagnostics();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memproses alert', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmittingAlert(false);
    }
  };

  const simulatedForecast = useMemo(() => {
    if (!diag) return null;
    const baseVel = diag.contractOutlook.weeklyVelocity || 0;
    const simVel = Math.max(0.1, baseVel * velocityMultiplier + extraWeeklyPoints);
    const rem = diag.contractOutlook.remainingWorkPoints;
    const weeksNeeded = Math.ceil(rem / simVel);
    const finishMs = new Date(diag.contractOutlook.cutOffDate).getTime() + weeksNeeded * 7 * 86400000;
    const finishIso = new Date(finishMs).toISOString().slice(0, 10);
    const targetEnd = `${filters.year}-12-20`;
    const riskStatus = finishIso <= targetEnd ? 'AMAN' : finishIso <= `${filters.year}-12-31` ? 'SEDANG' : 'TINGGI';
    return { simVel: Number(simVel.toFixed(1)), weeksNeeded, finishIso, riskStatus };
  }, [diag, velocityMultiplier, extraWeeklyPoints, filters.year]);

  if (loading) return <SkeletonDashboard />;
  if (error || !diag) return <ErrorState message={error?.message || 'Data tidak tersedia.'} onRetry={loadDiagnostics} />;

  const drillIds = (ids: string[]) => {
    if (!ids.length) {
      onNavigate('/pipeline');
      return;
    }
    onNavigate(`/pipeline?year=${filters.year}&ids=${ids.slice(0, 60).join(',')}`);
  };

  const filteredAlerts = diag.alerts.filter((a) => {
    if (alertStatusFilter !== 'ALL' && a.status !== alertStatusFilter) return false;
    if (alertCatFilter !== 'ALL' && a.category !== alertCatFilter) return false;
    return true;
  });

  const maxPareto = Math.max(1, ...diag.reasonPareto.map((r) => r.count));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Diagnostic & Bottleneck Dashboard</h1>
        </div>

        {user?.role !== 'KLIEN' && (
          <button
            type="button"
            disabled={evaluating}
            onClick={handleEvaluateRules}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{evaluating ? 'Mengevaluasi...' : 'Evaluasi Ulang 32 Aturan'}</span>
          </button>
        )}
      </div>

      <GlobalFilterBar filters={filters} onUpdate={onUpdateFilters} onReset={onResetFilters} />

      {/* Row 1: Contract Health Score + Health KPIs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Contract Health Score ({diag.year})</p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-display text-3xl font-bold text-[#123B63] tabular-nums">
                  {diag.healthScore.total}
                </span>
                <span className="text-xs font-mono text-slate-500">/ 100</span>
              </div>
            </div>
            <StatusBadge
              tone={
                diag.healthScore.status === 'GREEN'
                  ? 'success'
                  : diag.healthScore.status === 'YELLOW'
                  ? 'warning'
                  : 'danger'
              }
              label={
                diag.healthScore.status === 'GREEN'
                  ? 'SEHAT'
                  : diag.healthScore.status === 'YELLOW'
                  ? 'WASPADA'
                  : 'KRITIS'
              }
            />
          </div>
          <div className="mt-4 space-y-2">
            {diag.healthScore.components.map((comp) => (
              <div key={comp.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700">
                    {comp.label} <span className="text-slate-400">({comp.weight}%)</span>
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{comp.score}/100</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      comp.score >= 75 ? 'bg-[#2E7D5B]' : comp.score >= 50 ? 'bg-[#B7791F]' : 'bg-[#B42318]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, comp.score))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-4">
          <KpiCard
            label="Schedule Adherence"
            value={formatPercent(diag.scheduleHealth.adherencePct, 1)}
            subtext={`${diag.scheduleHealth.rescheduleCount} kali reschedule`}
            tone={diag.scheduleHealth.adherencePct >= 85 ? 'success' : 'warning'}
          />
          <KpiCard
            label="Jadwal Terlewat (DX-S02)"
            value={diag.scheduleHealth.conflictCount}
            subtext={`${diag.scheduleHealth.unscheduledCount} belum dijadwalkan`}
            tone={diag.scheduleHealth.conflictCount > 0 ? 'danger' : 'success'}
          />
          <KpiCard
            label="Inbox Dokumen (_inbox)"
            value={diag.documentHealth.inboxCount}
            subtext="Menunggu pemetaan kode alat"
            tone={diag.documentHealth.inboxCount > 0 ? 'warning' : 'success'}
            onClick={() => onNavigate('/documents?tab=inbox')}
            actionLabel="Buka Inbox"
          />
          <KpiCard
            label="Antrean Review QA/QC"
            value={diag.documentHealth.pendingReviewCount}
            subtext={`${diag.documentHealth.revisionCount} berstatus perlu revisi`}
            tone={diag.documentHealth.pendingReviewCount > 5 ? 'warning' : 'default'}
            onClick={() => onNavigate('/documents?tab=review')}
            actionLabel="Review Dokumen"
          />
          <KpiCard
            label="FINAL Belum Lengkap"
            value={diag.documentHealth.incompleteFinalDocsCount}
            subtext="Wajib Word/Excel + PDF FINAL"
            tone={diag.documentHealth.incompleteFinalDocsCount > 0 ? 'danger' : 'success'}
          />
          <KpiCard
            label="Alert Diagnostik Aktif"
            value={diag.alerts.filter((a) => a.status !== 'RESOLVED').length}
            subtext={`${diag.alerts.filter((a) => a.severity === 'HIGH' && a.status !== 'RESOLVED').length} prioritas HIGH`}
            tone={diag.alerts.some((a) => a.severity === 'HIGH' && a.status !== 'RESOLVED') ? 'danger' : 'warning'}
          />
        </div>
      </div>

      {/* Diagnostic Indicator Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {diag.indicators.map((ind) => (
          <button
            key={ind.key}
            type="button"
            onClick={() => drillIds(ind.affectedCycleIds)}
            className="text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-[#2F80C0] transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-[#123B63]">{ind.key}</span>
              <StatusBadge
                tone={ind.severity === 'CRITICAL' ? 'danger' : ind.severity === 'WARNING' ? 'warning' : 'success'}
                label={ind.severity}
                compact
              />
            </div>
            <p className="mt-1.5 text-xs font-semibold text-slate-900 line-clamp-2">{ind.title}</p>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">{ind.count}</span>
              <span className="font-mono text-[11px] text-slate-500">/ {ind.denominator}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Ambang: {ind.thresholdLabel}</p>
          </button>
        ))}
      </div>

      {/* Row 2: Little's Law Bottleneck Analysis */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#B7791F]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Analisis Bottleneck (Hukum Little: Cycle Time = WIP / Throughput)
              </h2>
              <p className="text-[11px] text-slate-500">
                Skor bottleneck = WIP × Rata-rata Lama Tinggal × Rasio (Masuk ÷ Keluar). Klik baris untuk drill-down.
              </p>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Tahap Pipeline</th>
                <th className="px-4 py-2.5 text-right font-semibold">WIP (Unit)</th>
                <th className="px-4 py-2.5 text-right font-semibold">In / Mg</th>
                <th className="px-4 py-2.5 text-right font-semibold">Out / Mg</th>
                <th className="px-4 py-2.5 text-right font-semibold">Avg Stay (Hari)</th>
                <th className="px-4 py-2.5 text-right font-semibold">Est. Cycle Time</th>
                <th className="px-4 py-2.5 text-right font-semibold">Skor Bottleneck</th>
                <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {diag.bottleneckAnalysis.map((b) => (
                <tr key={b.stage} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{b.label}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#123B63] tabular-nums">{b.wip}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{b.inPerWeek}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{b.outPerWeek}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{b.avgStayDays} h</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {b.estCycleTimeDays !== null ? `${b.estCycleTimeDays} hari` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        b.score >= 100 ? 'text-[#911B12]' : b.score >= 40 ? 'text-[#8F5B12]' : 'text-slate-700'
                      }`}
                    >
                      {b.score}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      disabled={b.cycleIds.length === 0}
                      onClick={() => drillIds(b.cycleIds)}
                      className="text-xs font-medium text-[#176B87] hover:underline disabled:opacity-40"
                    >
                      Lihat ({b.wip})
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 3: Aging Heatmap & Reason Pareto */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Aging Heatmap (Jenis Alat × Tahap Linear)
            </h2>
            <p className="text-[11px] text-slate-500">Klik sel angka untuk membuka daftar cycle di tahap tersebut.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-2 text-left font-semibold sticky left-0 bg-slate-50">Jenis</th>
                  {LINEAR_STAGES.map((st) => (
                    <th key={st} className="px-2 py-2 text-center font-semibold whitespace-nowrap">
                      {STAGE_METADATA[st].order}. {STAGE_METADATA[st].label.split(' ')[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {diag.agingHeatmap.map((row) => (
                  <tr key={row.equipmentTypeCode}>
                    <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white">
                      <span className="font-mono font-semibold text-[#123B63]">{row.equipmentTypeCode}</span>{' '}
                      <span className="text-slate-500 hidden sm:inline">{row.equipmentTypeName}</span>
                    </td>
                    {row.cells.map((cell) => {
                      const cls =
                        cell.count === 0
                          ? 'text-slate-300'
                          : cell.maxAgingStatus === 'OVERDUE'
                          ? 'bg-[#B42318]/15 text-[#911B12] font-semibold'
                          : cell.maxAgingStatus === 'WARNING'
                          ? 'bg-[#B7791F]/15 text-[#8F5B12] font-semibold'
                          : 'bg-[#2E7D5B]/10 text-[#1F5C41] font-medium';
                      return (
                        <td key={cell.stage} className="p-1 text-center">
                          <button
                            type="button"
                            disabled={cell.count === 0}
                            onClick={() => drillIds(cell.cycleIds)}
                            className={`w-full py-1 rounded font-mono tabular-nums ${cls}`}
                          >
                            {cell.count > 0 ? cell.count : '·'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">Pareto Alasan Hambatan (R01–R14)</h2>
            <p className="text-[11px] text-slate-500">
              Agregasi dari reschedule, pengembalian tahap, ON_HOLD, dan resolusi alert.
            </p>
          </div>
          {diag.reasonPareto.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada kode alasan tercatat pada periode ini.</p>
          ) : (
            <div className="space-y-2.5">
              {diag.reasonPareto.map((item) => (
                <div key={item.reasonCode} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-800 truncate">
                      <span className="font-mono font-semibold text-[#123B63]">{item.reasonCode}</span> — {item.label}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 shrink-0 tabular-nums">
                      {item.count} ({item.pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-[#176B87] rounded"
                      style={{ width: `${Math.round((item.count / maxPareto) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 4: What-If Forecast Simulator & Completeness Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#176B87]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-slate-900">Simulasi Forecast (What-If)</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <p className="text-slate-500">Sisa Poin Kontrak</p>
              <p className="font-mono font-semibold text-slate-900 tabular-nums">
                {diag.contractOutlook.remainingWorkPoints} poin
              </p>
            </div>
            <div>
              <p className="text-slate-500">Velocity Aktual</p>
              <p className="font-mono font-semibold text-slate-900 tabular-nums">
                {diag.contractOutlook.weeklyVelocity} poin/mg
              </p>
            </div>
            <div>
              <p className="text-slate-500">Proyeksi Baseline</p>
              <p className="font-mono font-semibold text-[#123B63]">
                {diag.contractOutlook.projectedFinishDate
                  ? formatWibDate(diag.contractOutlook.projectedFinishDate)
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Status Risiko</p>
              <StatusBadge
                tone={
                  diag.contractOutlook.riskStatus === 'AMAN'
                    ? 'success'
                    : diag.contractOutlook.riskStatus === 'SEDANG'
                    ? 'warning'
                    : 'danger'
                }
                label={diag.contractOutlook.riskStatus}
                compact
              />
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-700">Pengali Kapasitas Tim</span>
                <span className="font-mono font-semibold text-[#123B63]">{velocityMultiplier.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={velocityMultiplier}
                onChange={(e) => setVelocityMultiplier(Number(e.target.value))}
                className="w-full accent-[#123B63]"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-700">Tambahan Output Mingguan (Lembur/Vendor)</span>
                <span className="font-mono font-semibold text-[#123B63]">+{extraWeeklyPoints} poin/mg</span>
              </div>
              <input
                type="range"
                min={0}
                max={400}
                step={20}
                value={extraWeeklyPoints}
                onChange={(e) => setExtraWeeklyPoints(Number(e.target.value))}
                className="w-full accent-[#176B87]"
              />
            </div>
          </div>

          {simulatedForecast && (
            <div className="p-3.5 rounded-lg border border-[#2F80C0]/30 bg-[#2F80C0]/5 text-xs flex items-center justify-between gap-3">
              <div>
                <p className="text-slate-600">Hasil Simulasi ({simulatedForecast.simVel} poin/mg)</p>
                <p className="font-mono font-semibold text-[#123B63] mt-0.5">
                  Selesai dalam {simulatedForecast.weeksNeeded} minggu ({formatWibDate(simulatedForecast.finishIso)})
                </p>
              </div>
              <StatusBadge
                tone={
                  simulatedForecast.riskStatus === 'AMAN'
                    ? 'success'
                    : simulatedForecast.riskStatus === 'SEDANG'
                    ? 'warning'
                    : 'danger'
                }
                label={simulatedForecast.riskStatus}
                compact
              />
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Matriks Kelengkapan Dokumen Inti (Sampel Terinspeksi+)
            </h2>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Alat</th>
                  <th className="px-3 py-2 text-left font-semibold">Tahap</th>
                  <th className="px-3 py-2 text-center font-semibold">Foto Wajib</th>
                  <th className="px-3 py-2 text-center font-semibold">Draft</th>
                  <th className="px-3 py-2 text-center font-semibold">Final Word/Xls</th>
                  <th className="px-3 py-2 text-center font-semibold">Final PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {diag.completenessMatrix.map((row) => (
                  <tr
                    key={row.cycleId}
                    onClick={() => onNavigate(`/cycles/${row.cycleId}`)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-[#123B63]">{row.equipmentCode}</td>
                    <td className="px-3 py-2 text-slate-700">{STAGE_METADATA[row.stage].label}</td>
                    {[row.fotoComplete, row.draftReady, row.finalWordOrXls, row.finalPdf].map((ok, i) => (
                      <td key={i} className="px-3 py-2 text-center">
                        {ok ? (
                          <CheckCircle2 className="w-4 h-4 text-[#2E7D5B] inline" aria-label="Lengkap" />
                        ) : (
                          <XCircle className="w-4 h-4 text-slate-300 inline" aria-label="Belum lengkap" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Row 5: Alert Inbox & Resolution Workflow */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#B42318]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Kotak Masuk Alert Diagnostik (32 Aturan Aktif)
              </h2>
              <p className="text-[11px] text-slate-500">
                Penutupan alert terlambat (DX-F01/DX-S02) mewajibkan kode alasan R01–R14 untuk evaluasi Pareto.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={alertCatFilter}
              onChange={(e) => setAlertCatFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="FLOW">FLOW (Alur & SLA)</option>
              <option value="SCHEDULE">SCHEDULE</option>
              <option value="QUALITY">QUALITY (Data/Kalibrasi)</option>
              <option value="DOCUMENT">DOCUMENT</option>
              <option value="MILESTONE">MILESTONE</option>
              <option value="YOY">YOY</option>
            </select>
            <div className="flex gap-1 p-1 rounded-lg bg-slate-100">
              {(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'ALL'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAlertStatusFilter(st)}
                  className={`px-2.5 py-1 rounded font-medium ${
                    alertStatusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Tidak ada alert pada filter ini.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAlerts.slice(0, 40).map((a) => (
              <div key={a.id} className="p-4 flex flex-wrap items-start justify-between gap-4 hover:bg-slate-50/70">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#123B63]">{a.ruleId}</span>
                    <StatusBadge
                      tone={a.severity === 'HIGH' ? 'danger' : a.severity === 'MEDIUM' ? 'warning' : 'info'}
                      label={a.severity}
                      compact
                    />
                    <StatusBadge
                      tone={a.status === 'RESOLVED' ? 'success' : a.status === 'ACKNOWLEDGED' ? 'info' : 'warning'}
                      label={a.status}
                      compact
                    />
                    <button
                      type="button"
                      onClick={() => onNavigate(`/cycles/${a.cycleId}`)}
                      className="font-mono text-xs font-semibold text-[#176B87] hover:underline"
                    >
                      {a.equipmentCode}
                    </button>
                    <span className="text-xs text-slate-500">· {a.area} · Target PIC: {a.targetRole}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{a.ruleName}</p>
                  <p className="text-xs text-slate-600">{a.evidence}</p>
                  <p className="text-[11px] text-slate-500">Tindakan disarankan: {a.suggestedAction}</p>
                  {a.reasonCode && (
                    <p className="text-[11px] font-medium text-[#123B63]">
                      Kode Alasan: {a.reasonCode} {a.reasonNote ? `— ${a.reasonNote}` : ''}
                    </p>
                  )}
                </div>

                {user?.role !== 'KLIEN' && a.status !== 'RESOLVED' && (
                  <div className="flex items-center gap-2 shrink-0">
                    {a.status === 'OPEN' && (
                      <button
                        type="button"
                        onClick={() => openAlertModal(a, 'ACKNOWLEDGE')}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openAlertModal(a, 'RESOLVE')}
                      className="px-3 py-1.5 rounded-lg bg-[#2E7D5B] hover:bg-[#236348] text-white text-xs font-medium"
                    >
                      Selesaikan
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Tindak Lanjut Alert */}
      <Modal
        open={Boolean(activeAlert)}
        onClose={() => setActiveAlert(null)}
        title={alertAction === 'RESOLVE' ? 'Selesaikan Alert Diagnostik' : 'Acknowledge Alert Diagnostik'}
        subtitle={activeAlert ? `[${activeAlert.ruleId}] ${activeAlert.equipmentCode} — ${activeAlert.ruleName}` : ''}
      >
        {activeAlert && (
          <form onSubmit={handleSubmitAlertAction} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
              {activeAlert.evidence}
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kode Alasan Kendala (Kamus R01–R14)</label>
              <select
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value as ReasonCode)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {REASON_CODES.map((rc) => (
                  <option key={rc.code} value={rc.code}>
                    {rc.code} — {rc.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Catatan Tindak Lanjut {reasonCode === 'R14' ? '(Wajib untuk R14)' : '(Opsional)'}
              </label>
              <textarea
                rows={3}
                required={reasonCode === 'R14'}
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="Jelaskan tindakan korektif atau alasan kendala di lapangan..."
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveAlert(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingAlert}
                className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
              >
                {submittingAlert ? 'Menyimpan...' : alertAction === 'RESOLVE' ? 'Selesaikan Alert' : 'Acknowledge'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
