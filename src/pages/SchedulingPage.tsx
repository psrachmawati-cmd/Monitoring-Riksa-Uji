import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarPlus,
  Download,
  Sparkles,
  UserX,
  Wrench,
} from 'lucide-react';
import {
  BrevetRemindersPayload,
  DisnakerAttendance,
  InspectionCycle,
  InspectorUnavailability,
  REASON_CODES,
  ReasonCode,
  ScheduleHistoryRecord,
  ScheduleRecord,
  ScheduleValidationResult,
  ShutdownWindow,
  UserCompetency,
} from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatPercent, formatWibDateTime, formatWibTimeRange } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, SkeletonTable, UnauthorizedState } from '../components/ui/States';
import { Modal } from '../components/ui/Overlay';

interface WorkloadItem {
  inspectorId: string;
  inspectorName: string;
  totalSchedules: number;
  activeUpcoming: number;
  activeMinutes: number;
  utilizationPct: number;
  completed: number;
  competencies: UserCompetency[];
}

interface SchedulesPayload {
  schedules: ScheduleRecord[];
  workload: WorkloadItem[];
  adherence: { totalScheduled: number; dueOrCompleted: number; onTime: number; adherencePct: number };
  shutdownWindows: ShutdownWindow[];
  unavailabilities: InspectorUnavailability[];
  scheduleHistory: ScheduleHistoryRecord[];
  baselineApproved: boolean;
  baselineApprovedBy: string | null;
  baselineApprovedAt: string | null;
  unscheduledCycles: InspectionCycle[];
}

interface BatchSuggestionItem {
  batchId: string;
  equipmentTypeName: string;
  area: string;
  cycleIds: string[];
  equipmentCodes: string[];
  priorityScore: number;
  status: 'PROPOSED' | 'OVERFLOW_TIDAK_TERTAMPUNG';
  inspectorId?: string;
  inspectorName?: string;
  suggestedDate?: string;
  reason?: string;
}

function ScheduleAlertBanner({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div
      role="alert"
      className="p-3 rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 text-[#911B12] space-y-1 text-xs"
    >
      <div className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Alert Penjadwalan:</span>
      </div>
      {messages.map((msg, i) => (
        <p key={i} className="pl-5">
          • {msg}
        </p>
      ))}
    </div>
  );
}

export function SchedulingPage({
  filters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onNavigate: (path: string) => void;
}) {
  const { user, meta } = useAuth();
  const { pushToast } = useToast();
  const [data, setData] = useState<SchedulesPayload | null>(null);
  const [brevetData, setBrevetData] = useState<BrevetRemindersPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'list' | 'unscheduled' | 'shutdown' | 'history'>('list');
  const [selectedInspectorFilter, setSelectedInspectorFilter] = useState(() => {
    return new URLSearchParams(window.location.search).get('inspectorId') || '';
  });

  useEffect(() => {
    const syncFromUrl = () => {
      const nextInsp = new URLSearchParams(window.location.search).get('inspectorId') || '';
      setSelectedInspectorFilter(nextInsp);
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  // Create single schedule modal
  const [createOpen, setCreateOpen] = useState(false);
  const [selCycleId, setSelCycleId] = useState('');
  const [selInspectorId, setSelInspectorId] = useState('');
  const [startDate, setStartDate] = useState('2026-12-08');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [disnaker, setDisnaker] = useState<DisnakerAttendance>('NOT_NEEDED');
  const [notes, setNotes] = useState('');
  const [overrideRemark, setOverrideRemark] = useState('');
  const [validation, setValidation] = useState<ScheduleValidationResult | null>(null);

  // Batch Suggest modal
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestResult, setSuggestResult] = useState<{
    totalUnscheduled: number;
    proposedBatches: number;
    overflowBatches: number;
    suggestions: BatchSuggestionItem[];
  } | null>(null);
  const [suggestAlerts, setSuggestAlerts] = useState<string[]>([]);

  // Manual Bulk Selection
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState('2026-12-09');
  const [bulkInspectorId, setBulkInspectorId] = useState('');
  const [bulkAlerts, setBulkAlerts] = useState<string[]>([]);
  const [bulkAllBlocked, setBulkAllBlocked] = useState(false);

  // Reschedule modal
  const [reschedTarget, setReschedTarget] = useState<ScheduleRecord | null>(null);
  const [reschedStart, setReschedStart] = useState('2026-12-08T09:00');
  const [reschedEnd, setReschedEnd] = useState('2026-12-08T11:00');
  const [reschedInspector, setReschedInspector] = useState('');
  const [reschedCode, setReschedCode] = useState<ReasonCode>('R01');
  const [reschedReason, setReschedReason] = useState('');
  const [reschedValidation, setReschedValidation] = useState<ScheduleValidationResult | null>(null);

  // Unavailability modal
  const [unavOpen, setUnavOpen] = useState(false);
  const [unavUserId, setUnavUserId] = useState('');
  const [unavStart, setUnavStart] = useState('2026-12-08T08:00');
  const [unavEnd, setUnavEnd] = useState('2026-12-08T17:00');
  const [unavReason, setUnavReason] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const canManageSchedule = user?.role === 'KOORDINATOR' || user?.role === 'PM' || user?.role === 'ADMIN';
  const canRecordUnavail = canManageSchedule || user?.role === 'INSPEKTOR';

  const loadData = useCallback(async () => {
    if (user?.role === 'KLIEN') return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ year: String(filters.year) });
      if (selectedInspectorFilter) qs.set('inspectorId', selectedInspectorFilter);
      const [res, brevetRes] = await Promise.all([
        apiRequest<SchedulesPayload>(`/api/schedules?${qs.toString()}`),
        apiRequest<BrevetRemindersPayload>(`/api/brevet-reminders?year=${filters.year}`).catch(() => null),
      ]);
      setData(res.data);
      if (brevetRes) setBrevetData(brevetRes.data);
      if (res.data.unscheduledCycles.length > 0 && !selCycleId) {
        setSelCycleId(res.data.unscheduledCycles[0].id);
      }
      if (meta?.inspectors.length && !selInspectorId) {
        setSelInspectorId(meta.inspectors[0].id);
        setBulkInspectorId(meta.inspectors[0].id);
        setUnavUserId(meta.inspectors[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [filters.year, selectedInspectorFilter, user?.role, meta?.inspectors, selCycleId, selInspectorId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live pre-validation for create modal
  useEffect(() => {
    if (!createOpen || !selCycleId || !selInspectorId) {
      setValidation(null);
      return;
    }
    const plannedStart = `${startDate}T${startTime}:00+07:00`;
    const plannedEnd = `${startDate}T${endTime}:00+07:00`;
    apiRequest<ScheduleValidationResult>('/api/schedules/validate', {
      method: 'POST',
      body: JSON.stringify({
        cycleId: selCycleId,
        inspectorId: selInspectorId,
        plannedStart,
        plannedEnd,
        disnakerAttendance: disnaker,
      }),
    })
      .then((res) => setValidation(res.data))
      .catch(() => setValidation(null));
  }, [createOpen, selCycleId, selInspectorId, startDate, startTime, endTime, disnaker]);

  // Live pre-validation for reschedule modal
  useEffect(() => {
    if (!reschedTarget || !reschedInspector || !reschedStart || !reschedEnd) {
      setReschedValidation(null);
      return;
    }
    apiRequest<ScheduleValidationResult>('/api/schedules/validate', {
      method: 'POST',
      body: JSON.stringify({
        cycleId: reschedTarget.cycleId,
        inspectorId: reschedInspector,
        plannedStart: `${reschedStart}:00+07:00`,
        plannedEnd: `${reschedEnd}:00+07:00`,
        disnakerAttendance: reschedTarget.disnakerAttendance,
        ignoreScheduleId: reschedTarget.id,
      }),
    })
      .then((res) => setReschedValidation(res.data))
      .catch(() => setReschedValidation(null));
  }, [reschedTarget, reschedInspector, reschedStart, reschedEnd]);

  // Live pre-validation for manual bulk modal
  useEffect(() => {
    if (!bulkOpen || !bulkInspectorId || !bulkDate || selectedBulkIds.length === 0) {
      setBulkAlerts([]);
      setBulkAllBlocked(false);
      return;
    }
    let cancelled = false;
    const baseMs = new Date(`${bulkDate}T08:00:00+07:00`).getTime();
    Promise.all(
      selectedBulkIds.map(async (cycleId, idx) => {
        const sDt = new Date(baseMs + idx * 2 * 3600000);
        const eDt = new Date(sDt.getTime() + 2 * 3600000);
        const cyc = data?.unscheduledCycles.find((c) => c.id === cycleId);
        const code = cyc?.equipmentCode || cycleId;
        try {
          const res = await apiRequest<ScheduleValidationResult>('/api/schedules/validate', {
            method: 'POST',
            body: JSON.stringify({
              cycleId,
              inspectorId: bulkInspectorId,
              plannedStart: sDt.toISOString(),
              plannedEnd: eDt.toISOString(),
              disnakerAttendance: 'NOT_NEEDED',
            }),
          });
          return {
            valid: res.data.valid,
            messages: res.data.hardConflicts.map((hc) => `${code}: ${hc.message}`),
          };
        } catch {
          return { valid: true, messages: [] as string[] };
        }
      })
    ).then((items) => {
      if (!cancelled) {
        setBulkAlerts(Array.from(new Set(items.flatMap((i) => i.messages))));
        setBulkAllBlocked(items.length > 0 && items.every((i) => !i.valid));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bulkOpen, bulkInspectorId, bulkDate, selectedBulkIds, data?.unscheduledCycles]);

  if (user?.role === 'KLIEN') {
    return <UnauthorizedState message="Akun KLIEN tidak memiliki akses ke modul Scheduling." />;
  }

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const plannedStart = `${startDate}T${startTime}:00+07:00`;
      const plannedEnd = `${startDate}T${endTime}:00+07:00`;
      await apiRequest('/api/schedules', {
        method: 'POST',
        body: JSON.stringify({
          cycleId: selCycleId,
          inspectorId: selInspectorId,
          plannedStart,
          plannedEnd,
          disnakerAttendance: disnaker,
          notes,
          overrideRemark,
        }),
      });
      pushToast({ type: 'success', title: 'Jadwal inspeksi berhasil dibuat' });
      setCreateOpen(false);
      setNotes('');
      setOverrideRemark('');
      await loadData();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({
        type: 'error',
        title: apiErr?.message || 'Gagal menjadwalkan',
        message: apiErr?.details?.join(' · '),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunSuggestBatch = async () => {
    setSuggestOpen(true);
    setSuggestAlerts([]);
    setSuggestLoading(true);
    try {
      const res = await apiRequest<NonNullable<typeof suggestResult>>('/api/schedules/suggest-batch', {
        method: 'POST',
        body: JSON.stringify({ year: filters.year }),
      });
      setSuggestResult(res.data);
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menjalankan usulan batch', message: err instanceof Error ? err.message : '' });
    } finally {
      setSuggestLoading(false);
    }
  };

  const handleApplyBatch = async (batch: BatchSuggestionItem) => {
    if (!batch.inspectorId || !batch.suggestedDate) return;
    setSubmitting(true);
    setSuggestAlerts([]);
    try {
      const res = await apiRequest<{
        results: Array<{ cycleId: string; equipmentCode: string; success: boolean; message: string }>;
      }>('/api/schedules/bulk', {
        method: 'POST',
        body: JSON.stringify({
          cycleIds: batch.cycleIds,
          inspectorId: batch.inspectorId,
          date: batch.suggestedDate,
          startTime: '08:00',
          disnakerAttendance: 'NOT_NEEDED',
        }),
      });
      const ok = res.data.results.filter((r) => r.success).length;
      const failed = res.data.results.filter((r) => !r.success);
      if (failed.length > 0) {
        const failMsgs = failed.map((f) => `${f.equipmentCode}: ${f.message}`);
        setSuggestAlerts(failMsgs);
        pushToast({
          type: ok > 0 ? 'warning' : 'error',
          title: `Alert Penjadwalan Batch ${batch.batchId}`,
          message: `${ok} dari ${res.data.results.length} unit berhasil dijadwalkan.`,
        });
      } else {
        pushToast({
          type: 'success',
          title: `Batch ${batch.batchId} diproses`,
          message: `${ok} dari ${res.data.results.length} unit berhasil dijadwalkan.`,
        });
        setSuggestOpen(false);
      }
      await loadData();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      const msgs = apiErr?.details?.length ? apiErr.details : [apiErr?.message || 'Gagal menjadwalkan batch'];
      setSuggestAlerts(msgs);
      pushToast({ type: 'error', title: 'Alert Penjadwalan', message: msgs.join(' · ') });
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualBulkSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBulkIds.length) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        results: Array<{ cycleId: string; equipmentCode: string; success: boolean; message: string }>;
      }>('/api/schedules/bulk', {
        method: 'POST',
        body: JSON.stringify({
          cycleIds: selectedBulkIds,
          inspectorId: bulkInspectorId,
          date: bulkDate,
          startTime: '08:00',
          disnakerAttendance: 'NOT_NEEDED',
        }),
      });
      const ok = res.data.results.filter((r) => r.success).length;
      const failed = res.data.results.filter((r) => !r.success);
      if (failed.length > 0) {
        const failMsgs = failed.map((f) => `${f.equipmentCode}: ${f.message}`);
        setBulkAlerts(failMsgs);
        pushToast({
          type: ok > 0 ? 'warning' : 'error',
          title: `Bulk scheduling (${ok}/${selectedBulkIds.length} berhasil)`,
          message: failMsgs[0],
        });
        if (ok > 0) {
          setSelectedBulkIds(failed.map((f) => f.cycleId));
        }
      } else {
        pushToast({ type: 'success', title: `Bulk scheduling selesai (${ok}/${selectedBulkIds.length} berhasil)` });
        setBulkOpen(false);
        setSelectedBulkIds([]);
      }
      await loadData();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      const msgs = apiErr?.details?.length ? apiErr.details : [apiErr?.message || 'Bulk scheduling gagal'];
      setBulkAlerts(msgs);
      pushToast({ type: 'error', title: 'Alert Penjadwalan', message: msgs.join(' · ') });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reschedTarget) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/schedules/${reschedTarget.id}/reschedule`, {
        method: 'PUT',
        body: JSON.stringify({
          plannedStart: `${reschedStart}:00+07:00`,
          plannedEnd: `${reschedEnd}:00+07:00`,
          inspectorId: reschedInspector || reschedTarget.inspectorId,
          reasonCode: reschedCode,
          reason: reschedReason,
        }),
      });
      pushToast({ type: 'success', title: 'Jadwal berhasil diperbarui' });
      setReschedTarget(null);
      setReschedReason('');
      await loadData();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({
        type: 'error',
        title: apiErr?.message || 'Reschedule gagal',
        message: apiErr?.details?.join(' · '),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateUnavailability = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/unavailability', {
        method: 'POST',
        body: JSON.stringify({
          userId: user?.role === 'INSPEKTOR' ? user.id : unavUserId,
          startAt: `${unavStart}:00+07:00`,
          endAt: `${unavEnd}:00+07:00`,
          reason: unavReason,
        }),
      });
      pushToast({ type: 'success', title: 'Ketidaktersediaan inspektor dicatat' });
      setUnavOpen(false);
      setUnavReason('');
      await loadData();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menyimpan ketidaktersediaan', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportEntryCsv = () => {
    if (!data) return;
    const rows = [
      'Kode Alat,Nama Alat,Jenis,Area,Inspektor,Mulai (WIB),Selesai (WIB),Pendampingan Disnaker,Status',
      ...data.schedules.map(
        (s) =>
          `"${s.equipmentCode}","${s.equipmentName}","${s.equipmentTypeName}","${s.area}","${s.inspectorName}","${formatWibDateTime(
            s.plannedStart
          )}","${formatWibDateTime(s.plannedEnd)}","${s.disnakerAttendance}","${s.status}"`
      ),
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jadwal_inspeksi_${filters.year}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Scheduling, SKP & Kapasitas</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportEntryCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ekspor Data</span>
          </button>

          {canRecordUnavail && (
            <button
              type="button"
              onClick={() => setUnavOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <UserX className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Catat Ketidaktersediaan</span>
            </button>
          )}

          {canManageSchedule && (
            <>
              <button
                type="button"
                onClick={handleRunSuggestBatch}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 text-xs font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Usulkan Batch Otomatis</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium"
              >
                <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Jadwalkan Inspeksi</span>
              </button>
            </>
          )}
        </div>
      </div>

      {loading || !data ? (
        <SkeletonTable rows={6} />
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Jadwal Terdaftar" value={data.adherence.totalScheduled} />
            <KpiCard
              label="Schedule Adherence"
              value={formatPercent(data.adherence.adherencePct, 1)}
              tone={data.adherence.adherencePct >= 85 ? 'success' : 'warning'}
            />
            <KpiCard
              label="Belum Dijadwalkan"
              value={data.unscheduledCycles.length}
              tone={data.unscheduledCycles.length > 0 ? 'warning' : 'success'}
            />
            <KpiCard label="Riwayat Reschedule" value={data.scheduleHistory.length} />
          </div>

          {/* Brevet Expiry Reminder Banner (Connected to Data > Reminder Brevet) */}
          {brevetData && (brevetData.summary.expired > 0 || brevetData.summary.expiringSoon > 0) && (
            <div className="rounded-xl border border-[#B7791F]/35 bg-[#B7791F]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 text-[#8F5B12]">
                <p className="font-semibold flex items-center gap-1.5">
                  <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Reminder Masa Berlaku Brevet:{' '}
                    {brevetData.summary.expired > 0 ? `${brevetData.summary.expired} kedaluwarsa, ` : ''}
                    {brevetData.summary.expiringSoon} berakhir dalam ≤ {brevetData.warningThresholdDays} hari
                  </span>
                </p>
                <p className="text-[#8F5B12]/90">
                  {brevetData.items
                    .filter((b) => b.status !== 'ACTIVE')
                    .map(
                      (b) =>
                        `${b.inspectorName} (${b.bidang}: ${
                          b.daysRemaining < 0 ? `lewat ${Math.abs(b.daysRemaining)} hari` : `${b.daysRemaining} hari lagi`
                        })`
                    )
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/brevet-reminders')}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#B7791F]/40 text-[#8F5B12] hover:bg-slate-50 font-semibold shrink-0"
              >
                Kelola Reminder Brevet
              </button>
            </div>
          )}

          {/* Inspector Utilization & Competency */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Beban Kerja, Utilisasi & SKP Kompetensi Inspektor
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/brevet-reminders')}
                className="text-xs font-medium text-[#176B87] hover:underline"
              >
                Cek Masa Berlaku Brevet →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {data.workload.map((w) => (
                <div key={w.inspectorId} className="rounded-lg border border-slate-200 p-3.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{w.inspectorName}</p>
                      <p className="text-[11px] text-slate-500">
                        {w.activeUpcoming} aktif · {w.completed} selesai
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-[#123B63] tabular-nums">{w.utilizationPct}%</span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        w.utilizationPct >= 90
                          ? 'bg-[#B42318]'
                          : w.utilizationPct >= 75
                          ? 'bg-[#B7791F]'
                          : 'bg-[#2E7D5B]'
                      }`}
                      style={{ width: `${Math.min(100, w.utilizationPct)}%` }}
                    />
                  </div>

                  <div className="pt-1 flex flex-wrap gap-1.5">
                    {w.competencies.map((comp) => {
                      const rem = brevetData?.items.find((b) => b.id === comp.id);
                      const toneClass =
                        rem?.status === 'EXPIRED'
                          ? 'bg-[#B42318]/10 text-[#911B12]'
                          : rem?.status === 'EXPIRING_SOON'
                          ? 'bg-[#B7791F]/15 text-[#8F5B12]'
                          : 'bg-slate-100 text-slate-700';
                      return (
                        <span
                          key={comp.id}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium tabular-nums ${toneClass}`}
                        >
                          SKP {comp.bidang} (s.d. {comp.validTo})
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 p-1 rounded-lg bg-slate-200/70 text-xs overflow-x-auto">
              {[
                { key: 'list', label: `Daftar Jadwal (${data.schedules.length})` },
                { key: 'unscheduled', label: `Belum Terjadwal (${data.unscheduledCycles.length})` },
                { key: 'shutdown', label: `Shutdown & Cuti (${data.shutdownWindows.length + data.unavailabilities.length})` },
                { key: 'history', label: `Riwayat Reschedule (${data.scheduleHistory.length})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key as typeof activeTab)}
                  className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                    activeTab === t.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'list' && user?.role !== 'INSPEKTOR' && (
              <select
                value={selectedInspectorFilter}
                onChange={(e) => setSelectedInspectorFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="">Semua Inspektor</option>
                {(meta?.inspectors || []).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fullName}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeTab === 'list' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
              {data.schedules.length === 0 ? (
                <EmptyState title="Belum ada jadwal" description="Belum ada jadwal tercatat pada filter ini." />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="px-4 py-2.5 text-left font-semibold">Alat & Area</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Waktu Pelaksanaan (WIB)</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Inspektor & Disnaker</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                      {canManageSchedule && <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.schedules.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/cycles/${s.cycleId}`)}
                            className="font-mono font-semibold text-[#123B63] hover:underline"
                          >
                            {s.equipmentCode}
                          </button>
                          <p className="text-[11px] text-slate-500">
                            {s.equipmentTypeName} · {s.area}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-800 whitespace-nowrap">
                          {formatWibTimeRange(s.plannedStart, s.plannedEnd)}
                          {s.isBaseline && <span className="block text-[10px] text-[#176B87]">Baseline</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-slate-900">{s.inspectorName}</p>
                          <p className="text-[11px] text-slate-500">Disnaker: {s.disnakerAttendance}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            tone={
                              s.status === 'COMPLETED'
                                ? 'success'
                                : s.status === 'RESCHEDULED'
                                ? 'warning'
                                : s.status === 'CANCELLED'
                                ? 'danger'
                                : 'info'
                            }
                            label={s.status}
                            compact
                          />
                        </td>
                        {canManageSchedule && (
                          <td className="px-4 py-2.5 text-right">
                            {s.status !== 'COMPLETED' && s.status !== 'CANCELLED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReschedTarget(s);
                                  setReschedInspector(s.inspectorId);
                                  setReschedStart(s.plannedStart.slice(0, 16));
                                  setReschedEnd(s.plannedEnd.slice(0, 16));
                                }}
                                className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                              >
                                Reschedule
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'unscheduled' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              {canManageSchedule && selectedBulkIds.length > 0 && (
                <div className="px-4 py-2.5 bg-[#123B63] text-white flex items-center justify-between text-xs">
                  <span>{selectedBulkIds.length} alat dipilih untuk bulk scheduling</span>
                  <button
                    type="button"
                    onClick={() => setBulkOpen(true)}
                    className="px-3 py-1 rounded bg-white text-[#123B63] font-semibold"
                  >
                    Jadwalkan Terpilih
                  </button>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      {canManageSchedule && <th className="px-3 py-2.5 w-8"></th>}
                      <th className="px-4 py-2.5 text-left font-semibold">Kode Alat</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Jenis & Bidang</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Area</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Shutdown</th>
                      {canManageSchedule && <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.unscheduledCycles.map((c) => {
                      const checked = selectedBulkIds.includes(c.id);
                      return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          {canManageSchedule && (
                            <td className="px-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedBulkIds((prev) =>
                                    checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                                  )
                                }
                              />
                            </td>
                          )}
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#123B63]">{c.equipmentCode}</td>
                          <td className="px-4 py-2.5">
                            {c.equipmentTypeName} · <span className="text-slate-500">{c.bidang}</span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{c.area}</td>
                          <td className="px-4 py-2.5">
                            {c.requiresShutdown ? (
                              <StatusBadge tone="warning" label="Wajib Shutdown" compact />
                            ) : (
                              <span className="text-slate-500">Tidak</span>
                            )}
                          </td>
                          {canManageSchedule && (
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelCycleId(c.id);
                                  setCreateOpen(true);
                                }}
                                className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 font-medium"
                              >
                                Jadwalkan
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'shutdown' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#176B87]" />
                  <h3 className="text-sm font-semibold text-slate-900">Jendela Shutdown Pabrik</h3>
                </div>
                <div className="space-y-2 text-xs">
                  {data.shutdownWindows.map((sw) => (
                    <div key={sw.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{sw.label}</span>
                        <StatusBadge tone="info" label={sw.area} compact />
                      </div>
                      <p className="font-mono text-slate-600 mt-1">{formatWibTimeRange(sw.startAt, sw.endAt)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <UserX className="w-4 h-4 text-[#B42318]" />
                  <h3 className="text-sm font-semibold text-slate-900">Catatan Ketidaktersediaan Inspektor</h3>
                </div>
                {data.unavailabilities.length === 0 ? (
                  <p className="text-xs text-slate-500">Tidak ada cuti/tugas luar tercatat.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {data.unavailabilities.map((u) => (
                      <div key={u.id} className="p-3 rounded-lg border border-slate-200">
                        <p className="font-semibold text-slate-900">{u.userName}</p>
                        <p className="font-mono text-slate-600 mt-0.5">{formatWibTimeRange(u.startAt, u.endAt)}</p>
                        <p className="text-slate-600 mt-0.5">Alasan: {u.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
              {data.scheduleHistory.length === 0 ? (
                <EmptyState title="Belum ada riwayat reschedule" description="Perubahan jadwal akan tercatat di sini." />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="px-4 py-2.5 text-left font-semibold">Waktu Ubah</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Perubahan Jadwal</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Kode & Alasan</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Diubah Oleh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.scheduleHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                          {formatWibDateTime(h.changedAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-mono text-slate-600">{formatWibDateTime(h.oldStart)}</p>
                          <p className="font-mono font-semibold text-[#123B63]">→ {formatWibDateTime(h.newStart)}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono font-semibold text-[#123B63]">{h.reasonCode}</span> — {h.reason}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{h.changedByName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal Single Schedule */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Jadwalkan Inspeksi Baru"
      >
        <form onSubmit={handleCreateSchedule} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Inspection Cycle</label>
            <select
              value={selCycleId}
              onChange={(e) => setSelCycleId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              {(data?.unscheduledCycles || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.equipmentCode} — {c.equipmentTypeName} ({c.area} · {c.bidang})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Inspektor (Ahli K3)</label>
            <select
              value={selInspectorId}
              onChange={(e) => setSelInspectorId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              {(meta?.inspectors || []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.fullName} ({i.competencies.map((c) => c.bidang).join(', ')})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tanggal</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mulai (WIB)</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Selesai (WIB)</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Pendampingan Disnaker</label>
            <select
              value={disnaker}
              onChange={(e) => setDisnaker(e.target.value as DisnakerAttendance)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              <option value="NOT_NEEDED">Tidak Perlu (NOT_NEEDED)</option>
              <option value="PENDING">Menunggu Konfirmasi (PENDING)</option>
              <option value="CONFIRMED">Terkonfirmasi (CONFIRMED)</option>
            </select>
          </div>

          {validation && validation.softWarnings.length > 0 && (
            <div className="p-3 rounded-lg border border-[#B7791F]/35 bg-[#B7791F]/10 text-[#8F5B12] space-y-1 text-xs">
              {validation.softWarnings.map((sw, idx) => (
                <p key={idx}>• {sw.message}</p>
              ))}
            </div>
          )}

          <ScheduleAlertBanner messages={validation?.hardConflicts.map((hc) => hc.message) || []} />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || (validation ? !validation.valid : false)}
              className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Suggest Batch */}
      <Modal
        open={suggestOpen}
        onClose={() => setSuggestOpen(false)}
        title="Usulan Batch Jadwal Otomatis"
        maxWidthClass="max-w-2xl"
      >
        {suggestLoading || !suggestResult ? (
          <div className="py-8 text-center text-xs text-slate-500">Menghitung kapasitas dan mengelompokkan alat...</div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <p className="text-slate-500">Belum Dijadwalkan</p>
                <p className="font-mono font-semibold text-slate-900">{suggestResult.totalUnscheduled} unit</p>
              </div>
              <div>
                <p className="text-slate-500">Batch Diusulkan</p>
                <p className="font-mono font-semibold text-[#1F5C41]">{suggestResult.proposedBatches} batch</p>
              </div>
              <div>
                <p className="text-slate-500">Overflow Kapasitas (DX-S01)</p>
                <p className="font-mono font-semibold text-[#911B12]">{suggestResult.overflowBatches} batch</p>
              </div>
            </div>

            <ScheduleAlertBanner messages={suggestAlerts} />

            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {suggestResult.suggestions.map((b) => (
                <div key={b.batchId} className="p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[#123B63]">{b.batchId}</span>
                      <StatusBadge
                        tone={b.status === 'PROPOSED' ? 'success' : 'danger'}
                        label={b.status === 'PROPOSED' ? 'TERTAMPUNG' : 'OVERFLOW'}
                        compact
                      />
                      <span className="text-slate-500">Prioritas: {b.priorityScore}</span>
                    </div>
                    <p className="font-medium text-slate-900">
                      {b.equipmentTypeName} · Area {b.area} ({b.cycleIds.length} unit)
                    </p>
                    {b.status === 'PROPOSED' ? (
                      <p className="text-slate-600">
                        Inspektor: {b.inspectorName} · Tanggal usulan: {b.suggestedDate}
                      </p>
                    ) : (
                      <p className="text-[#911B12]">{b.reason}</p>
                    )}
                  </div>
                  {b.status === 'PROPOSED' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleApplyBatch(b)}
                      className="px-3 py-1.5 rounded-lg bg-[#123B63] text-white font-medium shrink-0"
                    >
                      Jadwalkan Batch Ini
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Manual Bulk */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title={`Jadwalkan ${selectedBulkIds.length} Alat Sekaligus`}
      >
        <form onSubmit={handleManualBulkSchedule} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Inspektor Penanggung Jawab</label>
            <select
              value={bulkInspectorId}
              onChange={(e) => setBulkInspectorId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              {(meta?.inspectors || []).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Tanggal Pelaksanaan</label>
            <input
              type="date"
              value={bulkDate}
              onChange={(e) => setBulkDate(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <ScheduleAlertBanner messages={bulkAlerts} />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBulkOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || bulkAllBlocked}
              className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
            >
              Proses Bulk Schedule
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Reschedule */}
      <Modal
        open={Boolean(reschedTarget)}
        onClose={() => setReschedTarget(null)}
        title={`Reschedule · ${reschedTarget?.equipmentCode || ''}`}
      >
        {reschedTarget && (
          <form onSubmit={handleReschedule} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Inspektor</label>
              <select
                value={reschedInspector}
                onChange={(e) => setReschedInspector(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {(meta?.inspectors || []).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mulai Baru (WIB)</label>
                <input
                  type="datetime-local"
                  value={reschedStart}
                  onChange={(e) => setReschedStart(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Selesai Baru (WIB)</label>
                <input
                  type="datetime-local"
                  value={reschedEnd}
                  onChange={(e) => setReschedEnd(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kode Alasan (R01–R14)</label>
              <select
                value={reschedCode}
                onChange={(e) => setReschedCode(e.target.value as ReasonCode)}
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
              <label className="block font-medium text-slate-700 mb-1">Penjelasan Alasan (Wajib)</label>
              <textarea
                rows={2}
                required
                value={reschedReason}
                onChange={(e) => setReschedReason(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>
            {reschedValidation && reschedValidation.softWarnings.length > 0 && (
              <div className="p-3 rounded-lg border border-[#B7791F]/35 bg-[#B7791F]/10 text-[#8F5B12] space-y-1 text-xs">
                {reschedValidation.softWarnings.map((sw, idx) => (
                  <p key={idx}>• {sw.message}</p>
                ))}
              </div>
            )}
            <ScheduleAlertBanner messages={reschedValidation?.hardConflicts.map((hc) => hc.message) || []} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReschedTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300">
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting || (reschedValidation ? !reschedValidation.valid : false)}
                className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
              >
                Simpan Perubahan Jadwal
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Unavailability */}
      <Modal
        open={unavOpen}
        onClose={() => setUnavOpen(false)}
        title="Catat Ketidaktersediaan Inspektor"
      >
        <form onSubmit={handleCreateUnavailability} className="space-y-3 text-xs">
          {user?.role !== 'INSPEKTOR' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Inspektor</label>
              <select
                value={unavUserId}
                onChange={(e) => setUnavUserId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {(meta?.inspectors || []).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mulai</label>
              <input
                type="datetime-local"
                value={unavStart}
                onChange={(e) => setUnavStart(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Selesai</label>
              <input
                type="datetime-local"
                value={unavEnd}
                onChange={(e) => setUnavEnd(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Alasan (Cuti / Sakit / Tugas Luar)</label>
            <input
              type="text"
              required
              value={unavReason}
              onChange={(e) => setUnavReason(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUnavOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              Simpan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
