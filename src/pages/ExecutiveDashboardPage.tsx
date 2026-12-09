import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  AlertTriangle,
  ArrowRight,
  Table2,
  BarChart3,
  Activity,
  CalendarClock,
  ShieldAlert,
} from 'lucide-react';
import { DashboardSummaryResponse, STAGE_METADATA } from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatPercent, formatWibDate, formatWibTimeRange } from '../lib/format';
import { GlobalFilters, buildFilterQueryString } from '../hooks/useGlobalFilters';
import { useToast } from '../context/ToastContext';
import { GlobalFilterBar } from '../components/ui/GlobalFilterBar';
import { KpiCard } from '../components/ui/KpiCard';
import { EmptyState, ErrorState, SkeletonGrid, SkeletonTable } from '../components/ui/States';
import { StageStatusBadge, StatusBadge } from '../components/ui/StatusBadge';

export function ExecutiveDashboardPage({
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
  const { pushToast } = useToast();
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [showChartTable, setShowChartTable] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildFilterQueryString(filters);
      const res = await apiRequest<DashboardSummaryResponse>(`/api/dashboard/summary?${qs}`);
      setSummary(res.data);
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      setError({
        message: apiErr?.message || 'Gagal memuat ringkasan dashboard.',
        code: apiErr?.code,
      });
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const drillToPipeline = (extra: Partial<GlobalFilters> & { minStageOrder?: number }) => {
    const { minStageOrder, ...filterPatch } = extra;
    const merged: Partial<GlobalFilters> = { ...filters, ...filterPatch };
    const qs = buildFilterQueryString(merged);
    const fullQs = minStageOrder ? `${qs}&minStageOrder=${minStageOrder}` : qs;
    onNavigate(`/pipeline?${fullQs}`);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          type: 'REKAP_PROGRES',
          format: 'CSV_EXCEL',
          year: filters.year,
          filtersSummary: `Tahun ${filters.year}${filters.area.length ? ` · Area ${filters.area.join(', ')}` : ''}`,
        }),
      });
      pushToast({
        type: 'success',
        title: 'Report job dibuat',
        message: 'Ekspor sedang diproses di halaman Reports.',
      });
      onNavigate('/reports');
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengekspor',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan',
      });
    } finally {
      setExporting(false);
    }
  };

  const maxStageCount =
    summary?.stageCounts.filter((s) => !s.isSpecial).reduce((m, s) => Math.max(m, s.count), 1) || 1;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Sertifikasi K3 Cab Padang</h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/diagnostics')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <Activity className="w-4 h-4 text-[#176B87]" aria-hidden="true" />
            <span>Buka Diagnostik</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || !summary}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{exporting ? 'Memproses...' : 'Ekspor Rekap'}</span>
          </button>
        </div>
      </div>

      {/* Global Filter Bar */}
      <GlobalFilterBar
        filters={filters}
        onUpdate={onUpdateFilters}
        onReset={onResetFilters}
        showAttentionToggle
      />

      {loading ? (
        <div className="space-y-6">
          <SkeletonGrid count={6} />
          <SkeletonTable rows={6} />
        </div>
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={loadSummary} />
      ) : !summary || summary.totalWithCancelled === 0 ? (
        <EmptyState
          title="Tidak ada Inspection Cycle pada filter ini"
          description="Belum ada data cycle yang cocok dengan kombinasi tahun kontrak, bidang, area, atau pencarian yang dipilih."
          actionLabel="Reset Filter"
          onAction={onResetFilters}
        />
      ) : (
        <>
          {/* Contract Health Score + Stage Gap Banner */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center shrink-0">
                  <span className="font-mono text-2xl font-bold text-[#123B63] tabular-nums leading-none">
                    {summary.healthScore.total}
                  </span>
                  <span className="text-[10px] text-slate-500 mt-0.5">/ 100</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-sm font-semibold text-slate-900">Contract Health Score</h2>
                    <StatusBadge
                      tone={
                        summary.healthScore.status === 'GREEN'
                          ? 'success'
                          : summary.healthScore.status === 'YELLOW'
                          ? 'warning'
                          : 'danger'
                      }
                      label={
                        summary.healthScore.status === 'GREEN'
                          ? 'Sehat'
                          : summary.healthScore.status === 'YELLOW'
                          ? 'Perlu Perhatian'
                          : 'Risiko Tinggi'
                      }
                      compact
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-600">
                    {summary.healthScore.components.map((comp) => (
                      <span key={comp.key} className="font-mono tabular-nums">
                        {comp.label}: <strong className="text-slate-900">{comp.score}</strong> ({comp.weight}%)
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/diagnostics')}
                className="text-xs font-medium text-[#176B87] hover:underline whitespace-nowrap"
              >
                Rincian Skor →
              </button>
            </div>

            <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-900">Stage Gap (Inspeksi → Laporan Selesai)</p>
                <p className="text-xs text-slate-600 mt-1">
                  <span className="font-mono font-bold text-[#B7791F] text-base tabular-nums">
                    {summary.stageGapInspectedToReportFinal}
                  </span>{' '}
                  unit sudah diinspeksi belum Laporan Selesai
                </p>
              </div>
              <button
                type="button"
                onClick={() => drillToPipeline({ stage: ['INSPECTED', 'REPORT_DRAFT', 'REPORT_REVIEW'] })}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Telusuri
              </button>
            </div>
          </div>

          {/* Row 2: 6 KPI Cards */}
          <section aria-label="Ringkasan KPI">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              <KpiCard
                label="Total Peralatan"
                value={summary.totalCyclesActive}
                denominator={`/${summary.totalWithCancelled} total`}
                onClick={() => drillToPipeline({})}
                actionLabel="Lihat semua"
              />
              <KpiCard
                label="Sudah Di Inspeksi"
                value={formatPercent(summary.inspectedPct)}
                denominator={`${summary.inspectedCount}/${summary.totalCyclesActive}`}
                tone="default"
                onClick={() => drillToPipeline({ minStageOrder: STAGE_METADATA.INSPECTED.order })}
                actionLabel="Telusuri"
              />
              <KpiCard
                label="Laporan Selesai"
                value={formatPercent(summary.reportFinalPct)}
                denominator={`${summary.reportFinalCount}/${summary.totalCyclesActive}`}
                tone="default"
                onClick={() => drillToPipeline({ minStageOrder: STAGE_METADATA.REPORT_FINAL.order })}
                actionLabel="Telusuri"
              />
              <KpiCard
                label="Suket"
                value={formatPercent(summary.suketIssuedPct)}
                denominator={`${summary.suketIssuedCount}/${summary.totalCyclesActive}`}
                tone="success"
                onClick={() => drillToPipeline({ minStageOrder: STAGE_METADATA.SUKET_ISSUED.order })}
                actionLabel="Telusuri"
              />
              <KpiCard
                label="Diserahkan"
                value={formatPercent(summary.handedOverPct)}
                denominator={`${summary.handedOverCount}/${summary.totalCyclesActive}`}
                tone="success"
                onClick={() => drillToPipeline({ stage: ['HANDED_OVER'] })}
                actionLabel="Telusuri"
              />
              <KpiCard
                label="Overdue / Berisiko"
                value={summary.overdueOrRiskCount}
                denominator={`/${summary.totalCyclesActive} aktif`}
                subtext={`${summary.onHoldCount} ditahan · ${summary.cancelledCount} dibatalkan`}
                tone={summary.overdueOrRiskCount > 0 ? 'danger' : 'success'}
                onClick={() => drillToPipeline({ onlyAttention: true })}
                actionLabel="Tindak lanjuti"
              />
            </div>
          </section>

          {/* Row 3: Stage Funnel + S-Curve & Forecast */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Distribusi Tahap Pipeline
                </h2>
                <button
                  type="button"
                  onClick={() => setShowChartTable((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {showChartTable ? <BarChart3 className="w-3.5 h-3.5" /> : <Table2 className="w-3.5 h-3.5" />}
                  <span>{showChartTable ? 'Tampilan Grafik' : 'Tabel Alternatif'}</span>
                </button>
              </div>

              {showChartTable ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 text-left">
                        <th className="py-2 font-medium">Tahap</th>
                        <th className="py-2 font-medium text-right">Jumlah Cycle</th>
                        <th className="py-2 font-medium text-right">Porsi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.stageCounts.map((s) => (
                        <tr key={s.stage} className="hover:bg-slate-50">
                          <td className="py-2 text-slate-800">{s.label}</td>
                          <td className="py-2 text-right font-mono tabular-nums font-medium">{s.count}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                            {summary.totalWithCancelled > 0
                              ? formatPercent((s.count / summary.totalWithCancelled) * 100, 1)
                              : '0,0%'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {summary.stageCounts
                    .filter((s) => !s.isSpecial)
                    .map((s) => {
                      const widthPct = Math.max(2, Math.round((s.count / maxStageCount) * 100));
                      return (
                        <button
                          key={s.stage}
                          type="button"
                          onClick={() => drillToPipeline({ stage: [s.stage] })}
                          className="w-full group flex items-center gap-3 text-left"
                        >
                          <span className="w-44 shrink-0 text-xs text-slate-700 group-hover:text-[#123B63] truncate">
                            {s.label}
                          </span>
                          <div className="flex-1 h-6 bg-slate-100 rounded-md overflow-hidden">
                            <div
                              className="h-full bg-[#176B87] group-hover:bg-[#123B63] transition-colors rounded-md"
                              style={{ width: `${s.count === 0 ? 0 : widthPct}%` }}
                            />
                          </div>
                          <span className="w-12 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {s.count}
                          </span>
                        </button>
                      );
                    })}

                  <div className="pt-3 mt-3 border-t border-slate-200 flex flex-wrap gap-3">
                    {summary.stageCounts
                      .filter((s) => s.isSpecial)
                      .map((s) => (
                        <button
                          key={s.stage}
                          type="button"
                          onClick={() => drillToPipeline({ stage: [s.stage] })}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-700"
                        >
                          <span>{s.label}:</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">{s.count}</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Kurva Progres (S-Curve) & Proyeksi
                </h2>

                {!summary.sCurve.available ? (
                  <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
                    <p className="text-xs font-medium text-slate-700">Data rencana belum tersedia</p>
                    <p className="text-[11px] text-slate-500 mt-1">{summary.sCurve.reason}</p>
                  </div>
                ) : (
                  <div className="mt-4">
                    <div className="flex items-center gap-4 text-[11px] text-slate-600 mb-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-[#94A3B8] inline-block" />
                        Rencana (Baseline)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-[#123B63] inline-block" />
                        Aktual ({formatPercent(summary.avgContractProgressPct)})
                      </span>
                    </div>
                    <SCurveSvg points={summary.sCurve.points} />
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-slate-900">Proyeksi Penyelesaian Kontrak</span>
                </div>
                {summary.forecast.available ? (
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 border border-slate-200 text-xs">
                    <div>
                      <p className="text-[11px] text-slate-500">Sisa Bobot</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {summary.forecast.remainingWorkPoints} poin
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Kecepatan</p>
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {summary.forecast.weeklyVelocity} poin/mgg
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Estimasi Selesai</p>
                      <p className="font-mono font-semibold text-[#B42318] tabular-nums">
                        {formatWibDate(summary.forecast.projectedFinishDate)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    {summary.forecast.reason}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Row 4: Progress Table per Equipment Type */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">Progres per Jenis Alat</h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 text-left font-semibold w-10">No</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Jenis Alat</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Bidang</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Jumlah</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Sudah Di Inspeksi</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Laporan Selesai</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Suket</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fotocopy/Jilid</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Diserahkan</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Progres</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.equipmentTypeSummary.map((row, idx) => (
                    <tr key={row.equipmentTypeId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        <button
                          type="button"
                          onClick={() => drillToPipeline({ equipmentTypeId: [row.equipmentTypeId] })}
                          className="text-left hover:text-[#176B87] hover:underline"
                        >
                          {row.equipmentTypeName}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.bidang}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => drillToPipeline({ equipmentTypeId: [row.equipmentTypeId] })}
                          className="hover:underline text-slate-900 font-semibold"
                        >
                          {row.totalActive}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            drillToPipeline({
                              equipmentTypeId: [row.equipmentTypeId],
                              minStageOrder: STAGE_METADATA.INSPECTED.order,
                            })
                          }
                          className="hover:underline text-[#176B87]"
                        >
                          {row.inspected}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            drillToPipeline({
                              equipmentTypeId: [row.equipmentTypeId],
                              minStageOrder: STAGE_METADATA.REPORT_FINAL.order,
                            })
                          }
                          className="hover:underline text-[#176B87]"
                        >
                          {row.reportFinal}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            drillToPipeline({
                              equipmentTypeId: [row.equipmentTypeId],
                              minStageOrder: STAGE_METADATA.SUKET_ISSUED.order,
                            })
                          }
                          className="hover:underline text-[#2E7D5B]"
                        >
                          {row.suketIssued}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            drillToPipeline({
                              equipmentTypeId: [row.equipmentTypeId],
                              minStageOrder: STAGE_METADATA.PRINTED_BOUND.order,
                            })
                          }
                          className="hover:underline text-slate-700"
                        >
                          {row.printedBound}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            drillToPipeline({
                              equipmentTypeId: [row.equipmentTypeId],
                              stage: ['HANDED_OVER'],
                            })
                          }
                          className="hover:underline text-[#1F5C41] font-medium"
                        >
                          {row.handedOver}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatPercent(row.avgProgressPct, 1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                  <tr>
                    <td className="px-4 py-2.5" colSpan={3}>
                      TOTAL
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{summary.totalCyclesActive}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#176B87]">
                      {summary.inspectedCount}{' '}
                      <span className="font-normal text-slate-500">({formatPercent(summary.inspectedPct)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#176B87]">
                      {summary.reportFinalCount}{' '}
                      <span className="font-normal text-slate-500">({formatPercent(summary.reportFinalPct)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#2E7D5B]">
                      {summary.suketIssuedCount}{' '}
                      <span className="font-normal text-slate-500">({formatPercent(summary.suketIssuedPct)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {summary.printedBoundCount}{' '}
                      <span className="font-normal text-slate-500">({formatPercent(summary.printedBoundPct)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#1F5C41]">
                      {summary.handedOverCount}{' '}
                      <span className="font-normal text-slate-500">({formatPercent(summary.handedOverPct)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatPercent(summary.avgContractProgressPct, 1)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* Row 5: Upcoming Schedules & Top Diagnostic Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#176B87]" aria-hidden="true" />
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Jadwal Inspeksi 7 Hari ke Depan
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/scheduling')}
                  className="text-xs font-medium text-[#176B87] hover:underline"
                >
                  Buka Jadwal →
                </button>
              </div>
              {summary.upcomingSchedules.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">Tidak ada jadwal dalam 7 hari ke depan.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {summary.upcomingSchedules.map((s) => (
                    <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/cycles/${s.cycleId}`)}
                          className="font-mono font-semibold text-[#123B63] hover:underline"
                        >
                          {s.equipmentCode}
                        </button>
                        <p className="text-slate-700 truncate">
                          {s.equipmentTypeName} · {s.area}
                        </p>
                        <p className="text-[11px] text-slate-500">{formatWibTimeRange(s.plannedStart, s.plannedEnd)}</p>
                      </div>
                      <span className="text-[11px] font-medium text-slate-600 shrink-0">{s.inspectorName}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#B42318]" aria-hidden="true" />
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Top Alert Diagnostik Aktif
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/diagnostics')}
                  className="text-xs font-medium text-[#176B87] hover:underline"
                >
                  Semua Alert →
                </button>
              </div>
              {summary.topAlerts.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">Seluruh indikator diagnostik aman.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {summary.topAlerts.map((a) => (
                    <div key={a.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#123B63]">{a.ruleId}</span>
                          <span className="font-medium text-slate-900 truncate">{a.equipmentCode}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5 line-clamp-2">{a.evidence}</p>
                      </div>
                      <StatusBadge
                        tone={a.severity === 'HIGH' ? 'danger' : a.severity === 'MEDIUM' ? 'warning' : 'info'}
                        label={a.severity}
                        compact
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Row 6: Needs Attention List */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Daftar Perlu Tindakan (Needs Attention)
              </h2>
              <button
                type="button"
                onClick={() => drillToPipeline({ onlyAttention: true })}
                className="text-xs font-medium text-[#176B87] hover:underline whitespace-nowrap"
              >
                Lihat seluruh daftar
              </button>
            </div>

            {summary.needsAttention.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Tidak ada cycle yang memerlukan eskalasi pada filter ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {summary.needsAttention.map((item) => (
                  <div
                    key={item.cycleId}
                    className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          item.severity === 'HIGH' ? 'text-[#B42318]' : 'text-[#B7791F]'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#123B63]">{item.equipmentCode}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-900">{item.equipmentTypeName}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600">{item.area}</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">{item.reason}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <StageStatusBadge stage={item.stage} compact />
                      <span className="text-xs text-slate-500 hidden sm:inline">PIC: {item.ownerName}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/cycles/${item.cycleId}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        <span>Detail</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function SCurveSvg({
  points,
}: {
  points: Array<{ weekLabel: string; plannedPct: number; actualPct: number | null }>;
}) {
  if (points.length === 0) return null;
  const w = 420;
  const h = 150;
  const padX = 28;
  const padY = 16;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const getX = (idx: number) => (points.length === 1 ? padX : padX + (idx / (points.length - 1)) * innerW);
  const getY = (pct: number) => padY + innerH - (Math.min(100, Math.max(0, pct)) / 100) * innerH;

  const plannedPath = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx)} ${getY(p.plannedPct)}`).join(' ');
  const actualPts = points.filter((p) => p.actualPct !== null);
  const actualPath = actualPts
    .map((p, idx) => {
      const origIdx = points.indexOf(p);
      return `${idx === 0 ? 'M' : 'L'} ${getX(origIdx)} ${getY(p.actualPct!)}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36 overflow-visible" role="img" aria-label="Grafik S-Curve rencana vs aktual">
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = getY(tick);
        return (
          <g key={tick}>
            <line x1={padX} y1={y} x2={w - padX} y2={y} stroke="#E2E8F0" strokeDasharray="2 2" />
            <text x={padX - 6} y={y + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
              {tick}%
            </text>
          </g>
        );
      })}
      <path d={plannedPath} fill="none" stroke="#94A3B8" strokeWidth="2" strokeDasharray="4 3" />
      {actualPath && <path d={actualPath} fill="none" stroke="#123B63" strokeWidth="2.5" />}
      {points.map((p, idx) => (
        <g key={p.weekLabel}>
          <circle cx={getX(idx)} cy={getY(p.plannedPct)} r="2.5" fill="#94A3B8" />
          {p.actualPct !== null && <circle cx={getX(idx)} cy={getY(p.actualPct)} r="3" fill="#123B63" />}
          <text x={getX(idx)} y={h - 2} textAnchor="middle" className="fill-slate-500 text-[8.5px]">
            {p.weekLabel}
          </text>
        </g>
      ))}
    </svg>
  );
}
