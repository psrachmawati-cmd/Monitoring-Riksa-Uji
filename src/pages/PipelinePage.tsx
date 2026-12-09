import React, { useCallback, useEffect, useState } from 'react';
import {
  Kanban,
  Table as TableIcon,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Plus,
} from 'lucide-react';
import {
  AllowedTransitionOption,
  InspectionCycle,
  LINEAR_STAGES,
  PipelineStage,
  REASON_CODES,
  ReasonCode,
  STAGE_METADATA,
} from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatPercent } from '../lib/format';
import { GlobalFilters, buildFilterQueryString } from '../hooks/useGlobalFilters';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilterBar } from '../components/ui/GlobalFilterBar';
import { AgingStatusBadge, StageStatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, ErrorState, SkeletonTable } from '../components/ui/States';
import { Modal } from '../components/ui/Overlay';

export function PipelinePage({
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
  const { user, meta, refreshMeta } = useAuth();
  const { pushToast } = useToast();

  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [cycles, setCycles] = useState<InspectionCycle[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'equipmentCode' | 'agingDays' | 'progressPct' | 'stageOrder'>('equipmentCode');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  // Selection for bulk action
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkTarget, setBulkTarget] = useState<PipelineStage>('SCHEDULED');
  const [bulkReasonCode, setBulkReasonCode] = useState<ReasonCode>('R12');
  const [bulkRemark, setBulkRemark] = useState('');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResults, setBulkResults] = useState<
    Array<{ cycleId: string; equipmentCode: string; success: boolean; message: string }> | null
  >(null);

  // Transition modal state
  const [transCycle, setTransCycle] = useState<InspectionCycle | null>(null);
  const [allowedOpts, setAllowedOpts] = useState<AllowedTransitionOption[]>([]);
  const [loadingOpts, setLoadingOpts] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<PipelineStage | ''>('');
  const [transReasonCode, setTransReasonCode] = useState<ReasonCode>('R01');
  const [transRemark, setTransRemark] = useState('');
  // Lightweight milestone inputs for Stage 7-10 (NO file upload)
  const [msDate, setMsDate] = useState('2026-12-07');
  const [msNumber, setMsNumber] = useState('');
  const [msRecipient, setMsRecipient] = useState('Unit SHE PT Semen Padang');
  const [msExpiryDate, setMsExpiryDate] = useState('');
  const [transSaving, setTransSaving] = useState(false);
  const [transError, setTransError] = useState<{ message: string; details: string[] } | null>(null);
  const [pendingCardId, setPendingCardId] = useState<string | null>(null);

  // Add new equipment/cycle modal state
  const [addOpen, setAddOpen] = useState(false);
  const [addCode, setAddCode] = useState('');
  const [addName, setAddName] = useState('');
  const [addTypeId, setAddTypeId] = useState('');
  const [addArea, setAddArea] = useState('');
  const [addCustomArea, setAddCustomArea] = useState('');
  const [addSpec, setAddSpec] = useState('');
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const pageSize = viewMode === 'kanban' ? 500 : 25;

  const extraParams = new URLSearchParams(window.location.search);
  const minStageOrder = extraParams.get('minStageOrder');
  const idsFilter = extraParams.get('ids');

  const loadCycles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildFilterQueryString(filters);
      const extra = [
        `page=${viewMode === 'kanban' ? 1 : page}`,
        `pageSize=${pageSize}`,
        `sortBy=${sortBy}`,
        `sortDir=${sortDir}`,
        minStageOrder ? `minStageOrder=${minStageOrder}` : '',
        idsFilter ? `ids=${idsFilter}` : '',
      ]
        .filter(Boolean)
        .join('&');
      const res = await apiRequest<InspectionCycle[]>(`/api/cycles?${qs}&${extra}`);
      setCycles(res.data);
      setTotal(res.meta.total);
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      setError({ message: apiErr?.message || 'Gagal memuat data pipeline.', code: apiErr?.code });
    } finally {
      setLoading(false);
    }
  }, [filters, page, pageSize, sortBy, sortDir, viewMode, minStageOrder, idsFilter]);

  useEffect(() => {
    loadCycles();
  }, [loadCycles]);

  const openTransitionModal = async (cycle: InspectionCycle, preselectTarget?: PipelineStage) => {
    setTransCycle(cycle);
    setTransError(null);
    setTransRemark('');
    setMsDate('2026-12-07');
    setMsNumber('');
    setMsRecipient('Unit SHE PT Semen Padang');
    setMsExpiryDate('');
    setSelectedTarget(preselectTarget || '');
    setLoadingOpts(true);
    try {
      const res = await apiRequest<AllowedTransitionOption[]>(`/api/cycles/${cycle.id}/allowed-transitions`);
      setAllowedOpts(res.data);
      if (!preselectTarget && res.data.length > 0) {
        setSelectedTarget(res.data[0].targetStage);
      }
    } catch (err) {
      setTransError({
        message: err instanceof Error ? err.message : 'Gagal memuat opsi transisi.',
        details: [],
      });
    } finally {
      setLoadingOpts(false);
    }
  };

  const selectedOption = allowedOpts.find((o) => o.targetStage === selectedTarget);

  const handleSubmitTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transCycle || !selectedTarget) return;
    setTransSaving(true);
    setTransError(null);
    try {
      const milestonePayload = selectedOption?.requiresMilestoneFields
        ? {
            date: msDate,
            number: msNumber || '-',
            recipient: selectedOption.requiresMilestoneFields === 'HANDED_OVER' ? msRecipient : undefined,
            expiryDate: msExpiryDate || undefined,
            notes: transRemark,
          }
        : undefined;

      await apiRequest(`/api/cycles/${transCycle.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          targetStage: selectedTarget,
          remark: transRemark,
          reasonCode: selectedOption?.requiresReasonCode ? transReasonCode : undefined,
          milestonePayload,
          idempotencyKey: `ui-${transCycle.id}-${selectedTarget}-${Date.now()}`,
        }),
      });
      pushToast({
        type: 'success',
        title: 'Tahap berhasil diperbarui',
        message: `${transCycle.equipmentCode} dipindah ke ${STAGE_METADATA[selectedTarget].label}.`,
      });
      setTransCycle(null);
      await loadCycles();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setTransError({ message: err.message, details: err.details });
      } else {
        setTransError({ message: 'Gagal menjalankan transisi tahap.', details: [] });
      }
    } finally {
      setTransSaving(false);
    }
  };

  const handleKanbanDrop = async (cycleId: string, targetStage: PipelineStage) => {
    const cycle = cycles.find((c) => c.id === cycleId);
    if (!cycle || cycle.currentStage === targetStage) return;
    if (user?.role === 'KLIEN') {
      pushToast({ type: 'error', title: 'Akses ditolak', message: 'KLIEN bersifat read-only.' });
      return;
    }

    const isBackwardOrSpecialOrMilestone =
      targetStage === 'ON_HOLD' ||
      targetStage === 'CANCELLED_NA' ||
      STAGE_METADATA[targetStage].isLightMilestone ||
      (!STAGE_METADATA[cycle.currentStage].isSpecial &&
        STAGE_METADATA[targetStage].order < STAGE_METADATA[cycle.currentStage].order);

    if (isBackwardOrSpecialOrMilestone) {
      await openTransitionModal(cycle, targetStage);
      return;
    }

    setPendingCardId(cycleId);
    try {
      await apiRequest(`/api/cycles/${cycleId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ targetStage }),
      });
      pushToast({
        type: 'success',
        title: 'Tahap dipindahkan',
        message: `${cycle.equipmentCode} → ${STAGE_METADATA[targetStage].label}`,
      });
      await loadCycles();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({
        type: 'error',
        title: 'Transisi ditolak backend',
        message: apiErr?.details?.length ? `${apiErr.message}: ${apiErr.details[0]}` : apiErr?.message || 'Gate tidak terpenuhi.',
      });
      await openTransitionModal(cycle, targetStage);
    } finally {
      setPendingCardId(null);
    }
  };

  const handleBulkSubmit = async () => {
    setBulkLoading(true);
    setBulkResults(null);
    try {
      const res = await apiRequest<{
        results: Array<{ cycleId: string; equipmentCode: string; success: boolean; message: string }>;
      }>('/api/cycles/bulk-transition', {
        method: 'POST',
        body: JSON.stringify({
          cycleIds: selectedIds,
          targetStage: bulkTarget,
          reasonCode: bulkReasonCode,
          remark: bulkRemark,
        }),
      });
      setBulkResults(res.data.results);
      await loadCycles();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Bulk transition gagal',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan',
      });
    } finally {
      setBulkLoading(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllVisible = () => {
    if (selectedIds.length === cycles.length) setSelectedIds([]);
    else setSelectedIds(cycles.map((c) => c.id));
  };

  const canBulk = user?.role !== 'KLIEN';
  const canCreateCycle = user?.role === 'ADMIN' || user?.role === 'PM' || user?.role === 'KOORDINATOR';
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const openAddModal = () => {
    setAddCode('');
    setAddName('');
    setAddTypeId(meta?.equipmentTypes[0]?.id || '');
    setAddArea(meta?.areas[0] || '');
    setAddCustomArea('');
    setAddSpec('');
    setAddError(null);
    setAddOpen(true);
  };

  const handleCreateEquipmentCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenArea = addArea === '__custom__' ? addCustomArea.trim() : addArea.trim();
    if (!addCode.trim() || !addTypeId || !chosenArea) {
      setAddError('Kode alat, jenis alat, dan area/lokasi wajib diisi.');
      return;
    }
    setAddSaving(true);
    setAddError(null);
    try {
      const res = await apiRequest<{ equipment: { code: string }; cycle: InspectionCycle }>('/api/cycles', {
        method: 'POST',
        body: JSON.stringify({
          code: addCode.trim(),
          name: addName.trim() || undefined,
          equipmentTypeId: addTypeId,
          area: chosenArea,
          spec: addSpec.trim() || undefined,
          contractYear: filters.year,
        }),
      });
      pushToast({
        type: 'success',
        title: 'Alat & pekerjaan ditambahkan',
        message: `${res.data.cycle.equipmentCode} (${res.data.cycle.equipmentTypeName}) masuk ke tahap Belum Terjadwal.`,
      });
      setAddOpen(false);
      await Promise.all([refreshMeta(), loadCycles()]);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menambahkan alat/pekerjaan.';
      setAddError(msg);
      pushToast({ type: 'error', title: 'Gagal menambahkan alat', message: msg });
    } finally {
      setAddSaving(false);
    }
  };

  const milestoneInputsReady =
    !selectedOption?.requiresMilestoneFields ||
    (Boolean(msDate) &&
      (selectedOption.requiresMilestoneFields !== 'SUKET_ISSUED' || Boolean(msNumber.trim())) &&
      (selectedOption.requiresMilestoneFields !== 'HANDED_OVER' || Boolean(msRecipient.trim())));

  const canConfirmTransition = Boolean(
    selectedOption && (selectedOption.gatePassed || (selectedOption.requiresMilestoneFields && milestoneInputsReady))
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Pipeline Pekerjaan</h1>
          <p className="text-xs text-slate-600 mt-1">
            Posisi seluruh Inspection Cycle tahun {filters.year} · Total sesuai filter:{' '}
            <span className="font-mono font-semibold text-slate-900">{total}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canCreateCycle && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tambah Alat / Pekerjaan</span>
            </button>
          )}

          <div className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-slate-200/70">
            <button
              type="button"
              onClick={() => {
                setViewMode('table');
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tabel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('kanban');
                setSelectedIds([]);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Kanban</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <GlobalFilterBar
        filters={filters}
        onUpdate={(patch) => {
          setPage(1);
          onUpdateFilters(patch);
        }}
        onReset={() => {
          setPage(1);
          window.history.replaceState(null, '', '/pipeline');
          onResetFilters();
        }}
        showStageFilter
        showAttentionToggle
      />

      {/* Bulk Action Bar */}
      {canBulk && selectedIds.length > 0 && viewMode === 'table' && (
        <div className="rounded-xl border border-[#2F80C0]/40 bg-[#2F80C0]/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#123B63]">
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span className="font-semibold font-mono">{selectedIds.length} cycle dipilih</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkResults(null);
                setBulkRemark('');
                setBulkModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#123B63] text-white text-xs font-medium hover:bg-[#0F3152]"
            >
              Pindah Tahap Massal
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal Pilih
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={8} />
      ) : error ? (
        <ErrorState message={error.message} code={error.code} onRetry={loadCycles} />
      ) : cycles.length === 0 ? (
        <EmptyState
          title="Tidak ada cycle ditemukan"
          description="Tidak ada Inspection Cycle yang cocok dengan filter yang diterapkan."
          actionLabel="Reset Filter"
          onAction={onResetFilters}
        />
      ) : viewMode === 'kanban' ? (
        <div className="space-y-6">
          <div className="flex gap-3 overflow-x-auto pb-3">
            {LINEAR_STAGES.map((stage) => {
              const colItems = cycles.filter((c) => c.currentStage === stage);
              return (
                <div
                  key={stage}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const cid = e.dataTransfer.getData('text/plain');
                    if (cid) handleKanbanDrop(cid, stage);
                  }}
                  className="w-72 shrink-0 rounded-xl border border-slate-200 bg-slate-100/70 flex flex-col max-h-[640px]"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white rounded-t-xl flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {STAGE_METADATA[stage].label}
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#123B63] bg-slate-100 px-2 py-0.5 rounded">
                      {colItems.length}
                    </span>
                  </div>

                  <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                    {colItems.slice(0, 40).map((item) => (
                      <div
                        key={item.id}
                        draggable={user?.role !== 'KLIEN'}
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', item.id)}
                        className={`rounded-lg border border-slate-200 bg-white p-3 space-y-2 transition-opacity ${
                          pendingCardId === item.id ? 'opacity-50 pointer-events-none' : 'hover:border-[#2F80C0]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/cycles/${item.id}`)}
                            className="font-mono text-xs font-semibold text-[#123B63] hover:underline text-left"
                          >
                            {item.equipmentCode}
                          </button>
                          <span className="font-mono text-[11px] font-medium text-slate-600 tabular-nums">
                            {item.progressPct}%
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-900 truncate">{item.equipmentTypeName}</p>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          <span>{item.area}</span>
                          <span>·</span>
                          <span className="truncate">{item.ownerName}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <AgingStatusBadge status={item.agingStatus} days={item.agingDays} />
                          {user?.role !== 'KLIEN' && (
                            <button
                              type="button"
                              onClick={() => openTransitionModal(item)}
                              className="text-[11px] font-medium text-[#176B87] hover:underline"
                            >
                              Pindah
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {colItems.length > 40 && (
                      <p className="text-[11px] text-center text-slate-500 py-1">
                        +{colItems.length - 40} item lainnya (gunakan Tabel atau filter untuk melihat semua)
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(['ON_HOLD', 'CANCELLED_NA'] as PipelineStage[]).map((special) => {
              const items = cycles.filter((c) => c.currentStage === special);
              return (
                <div key={special} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Lane Khusus: {STAGE_METADATA[special].label}
                    </h3>
                    <span className="font-mono text-xs font-semibold text-slate-700">{items.length}</span>
                  </div>
                  {items.length === 0 ? (
                    <p className="text-xs text-slate-500">Tidak ada cycle pada status ini.</p>
                  ) : (
                    <div className="space-y-2">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onNavigate(`/cycles/${item.id}`)}
                              className="font-mono font-semibold text-[#123B63] hover:underline"
                            >
                              {item.equipmentCode}
                            </button>
                            <span className="text-slate-500 ml-2">{item.equipmentTypeName}</span>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              {item.reasonCode ? `[${item.reasonCode}] ` : ''}
                              {item.holdReason || item.cancelReason || '—'}
                            </p>
                          </div>
                          {user?.role === 'PM' && special === 'ON_HOLD' && (
                            <button
                              type="button"
                              onClick={() => openTransitionModal(item)}
                              className="px-2.5 py-1 rounded border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 shrink-0"
                            >
                              Aktifkan
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  {canBulk && (
                    <th className="px-3 py-2.5 w-9">
                      <input
                        type="checkbox"
                        checked={cycles.length > 0 && selectedIds.length === cycles.length}
                        onChange={toggleAllVisible}
                        aria-label="Pilih semua baris"
                      />
                    </th>
                  )}
                  <th className="px-3 py-2.5 text-left font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('equipmentCode');
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }}
                      className="hover:text-slate-900"
                    >
                      Kode Alat
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold">Jenis & Area</th>
                  <th className="px-3 py-2.5 text-left font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('stageOrder');
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }}
                      className="hover:text-slate-900"
                    >
                      Tahap Saat Ini
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('progressPct');
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }}
                      className="hover:text-slate-900"
                    >
                      Progres
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('agingDays');
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      }}
                      className="hover:text-slate-900"
                    >
                      Aging & SLA
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-left font-semibold">PIC / Inspektor</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cycles.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    {canBulk && (
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={() => toggleSelect(c.id)}
                          aria-label={`Pilih ${c.equipmentCode}`}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/cycles/${c.id}`)}
                        className="font-mono font-semibold text-[#123B63] hover:underline"
                      >
                        {c.equipmentCode}
                      </button>
                      <p className="text-[11px] text-slate-500">{c.contractYear}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">{c.equipmentTypeName}</p>
                      <p className="text-[11px] text-slate-500">
                        {c.area} · {c.bidang}
                      </p>
                    </td>
                    <td className="px-3 py-2.5">
                      <StageStatusBadge stage={c.currentStage} compact />
                      {(c.holdReason || c.cancelReason) && (
                        <p className="text-[11px] text-slate-500 mt-1 max-w-[200px] truncate">
                          {c.reasonCode ? `[${c.reasonCode}] ` : ''}
                          {c.holdReason || c.cancelReason}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatPercent(c.progressPct, 0)}
                    </td>
                    <td className="px-3 py-2.5">
                      <AgingStatusBadge status={c.agingStatus} days={c.agingDays} />
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{c.ownerName}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {user?.role !== 'KLIEN' && c.currentStage !== 'CANCELLED_NA' && (
                          <button
                            type="button"
                            onClick={() => openTransitionModal(c)}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium"
                          >
                            Pindah Tahap
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate(`/cycles/${c.id}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#123B63] text-white hover:bg-[#0F3152] font-medium"
                        >
                          <span>Detail</span>
                          <ArrowRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden divide-y divide-slate-100">
            {cycles.map((c) => (
              <div key={c.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/cycles/${c.id}`)}
                      className="font-mono text-sm font-semibold text-[#123B63] hover:underline"
                    >
                      {c.equipmentCode}
                    </button>
                    <p className="text-xs text-slate-700">
                      {c.equipmentTypeName} · {c.area}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-900">{c.progressPct}%</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StageStatusBadge stage={c.currentStage} compact />
                  <AgingStatusBadge status={c.agingStatus} days={c.agingDays} />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">PIC: {c.ownerName}</span>
                  <div className="flex gap-2">
                    {user?.role !== 'KLIEN' && (
                      <button
                        type="button"
                        onClick={() => openTransitionModal(c)}
                        className="px-2.5 py-1 rounded border border-slate-300 text-xs font-medium text-slate-700"
                      >
                        Pindah
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate(`/cycles/${c.id}`)}
                      className="px-2.5 py-1 rounded bg-[#123B63] text-white text-xs font-medium"
                    >
                      Detail
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              Halaman {page} dari {totalPages} ({total} cycle)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-100"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-100"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage Transition Modal */}
      <Modal
        open={Boolean(transCycle)}
        onClose={() => setTransCycle(null)}
        title={`Transisi Tahap · ${transCycle?.equipmentCode || ''}`}
        subtitle={
          transCycle
            ? `Tahap saat ini: ${STAGE_METADATA[transCycle.currentStage].label} (${transCycle.contractYear})`
            : undefined
        }
      >
        {loadingOpts ? (
          <p className="text-xs text-slate-500 py-4">Memeriksa izin dan syarat gate dari server...</p>
        ) : allowedOpts.length === 0 ? (
          <div className="text-xs text-slate-600 py-2">
            Tidak ada transisi tahap yang diizinkan untuk peran Anda pada cycle ini.
          </div>
        ) : (
          <form onSubmit={handleSubmitTransition} className="space-y-4">
            {transError && (
              <div className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-3 text-xs text-[#911B12] space-y-1">
                <p className="font-semibold">{transError.message}</p>
                {transError.details.map((d, i) => (
                  <p key={i}>· {d}</p>
                ))}
              </div>
            )}

            <div>
              <label htmlFor="target-stage" className="block text-xs font-medium text-slate-700 mb-1.5">
                Pilih Tahap Tujuan
              </label>
              <select
                id="target-stage"
                value={selectedTarget}
                onChange={(e) => setSelectedTarget(e.target.value as PipelineStage)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs text-slate-900 bg-white"
              >
                {allowedOpts.map((opt) => (
                  <option key={opt.targetStage} value={opt.targetStage}>
                    {opt.label} {opt.isBackward ? '(Mundur)' : opt.isSpecial ? '(Khusus)' : ''}{' '}
                    {!opt.gatePassed && !opt.requiresMilestoneFields ? '— Gate belum terpenuhi' : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedOption && !selectedOption.requiresMilestoneFields && (
              <div
                className={`rounded-lg border p-3 text-xs ${
                  selectedOption.gatePassed
                    ? 'border-[#2E7D5B]/30 bg-[#2E7D5B]/5 text-[#1F5C41]'
                    : 'border-[#B42318]/30 bg-[#B42318]/5 text-[#911B12]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {selectedOption.gatePassed ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {selectedOption.gatePassed
                      ? 'Seluruh prasyarat gate terpenuhi'
                      : 'Prasyarat gate belum terpenuhi'}
                  </span>
                </div>
                {!selectedOption.gatePassed && (
                  <ul className="mt-1.5 space-y-1 pl-6 list-disc">
                    {selectedOption.gateReasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Lightweight Milestone Fields for Stage 7-10 (NO file upload in v2.0) */}
            {selectedOption?.requiresMilestoneFields && (
              <div className="rounded-lg border border-[#2F80C0]/30 bg-[#2F80C0]/5 p-3.5 space-y-3 text-xs">
                <p className="font-semibold text-[#123B63]">
                  Pencatatan Milestone Ringan (Tanpa Unggah Scan Berkas)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Tanggal Milestone *</label>
                    <input
                      type="date"
                      value={msDate}
                      onChange={(e) => setMsDate(e.target.value)}
                      className="w-full h-9 px-2.5 rounded border border-slate-300 bg-white text-xs"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      {selectedOption.requiresMilestoneFields === 'SUKET_ISSUED'
                        ? 'Nomor SUKET *'
                        : 'Nomor Surat / Referensi'}
                    </label>
                    <input
                      type="text"
                      value={msNumber}
                      onChange={(e) => setMsNumber(e.target.value)}
                      placeholder={
                        selectedOption.requiresMilestoneFields === 'SUKET_ISSUED'
                          ? 'Contoh: 560/114/DISNAKER-SUMBAR/2026'
                          : 'Nomor pengantar / tanda terima'
                      }
                      className="w-full h-9 px-2.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  {selectedOption.requiresMilestoneFields === 'SUKET_ISSUED' && (
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Masa Berlaku SUKET</label>
                      <input
                        type="date"
                        value={msExpiryDate}
                        onChange={(e) => setMsExpiryDate(e.target.value)}
                        className="w-full h-9 px-2.5 rounded border border-slate-300 bg-white text-xs"
                      />
                    </div>
                  )}
                  {selectedOption.requiresMilestoneFields === 'HANDED_OVER' && (
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 mb-1">Penerima di Unit SHE *</label>
                      <input
                        type="text"
                        value={msRecipient}
                        onChange={(e) => setMsRecipient(e.target.value)}
                        className="w-full h-9 px-2.5 rounded border border-slate-300 bg-white text-xs"
                        required
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {selectedOption?.requiresReasonCode && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kode Alasan Terkontrol (R01–R14) *
                </label>
                <select
                  value={transReasonCode}
                  onChange={(e) => setTransReasonCode(e.target.value as ReasonCode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {REASON_CODES.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} — {r.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="trans-remark" className="block text-xs font-medium text-slate-700 mb-1.5">
                Catatan / Alasan {selectedOption?.requiresRemark ? '(Wajib diisi)' : '(Opsional)'}
              </label>
              <textarea
                id="trans-remark"
                rows={3}
                value={transRemark}
                onChange={(e) => setTransRemark(e.target.value)}
                placeholder={
                  selectedOption?.requiresRemark
                    ? 'Jelaskan alasan transisi mundur, ditahan, atau dibatalkan...'
                    : 'Catatan tambahan untuk riwayat tahap...'
                }
                className="w-full p-2.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#2F80C0]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransCycle(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={transSaving || !canConfirmTransition}
                className="px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-50 text-white text-xs font-medium"
              >
                {transSaving ? 'Menyimpan...' : 'Konfirmasi Transisi'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Bulk Transition Modal */}
      <Modal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title="Pindah Tahap Massal (Bulk Transition)"
        subtitle={`${selectedIds.length} cycle dipilih untuk dievaluasi oleh backend`}
      >
        <div className="space-y-4">
          {!bulkResults ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Tahap Tujuan</label>
                <select
                  value={bulkTarget}
                  onChange={(e) => setBulkTarget(e.target.value as PipelineStage)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {(Object.keys(STAGE_METADATA) as PipelineStage[]).map((st) => (
                    <option key={st} value={st}>
                      {STAGE_METADATA[st].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Kode Alasan (Bila mundur / Hold / N-A)</label>
                <select
                  value={bulkReasonCode}
                  onChange={(e) => setBulkReasonCode(e.target.value as ReasonCode)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {REASON_CODES.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} — {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan / Alasan
                </label>
                <textarea
                  rows={2}
                  value={bulkRemark}
                  onChange={(e) => setBulkRemark(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleBulkSubmit}
                  disabled={bulkLoading}
                  className="px-4 py-2 rounded-lg bg-[#123B63] text-white text-xs font-medium disabled:opacity-50"
                >
                  {bulkLoading ? 'Memproses...' : 'Jalankan Bulk Transition'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-[#1F5C41]">
                  Berhasil: {bulkResults.filter((r) => r.success).length}
                </span>
                <span className="text-[#911B12]">
                  Gagal: {bulkResults.filter((r) => !r.success).length}
                </span>
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {bulkResults.map((r) => (
                  <div key={r.cycleId} className="p-2.5 flex items-start gap-2 text-xs">
                    {r.success ? (
                      <CheckCircle2 className="w-4 h-4 text-[#2E7D5B] shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-mono font-semibold text-slate-900">{r.equipmentCode}</p>
                      <p className="text-slate-600">{r.message}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setBulkModalOpen(false);
                    setSelectedIds([]);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#123B63] text-white text-xs font-medium"
                >
                  Selesai
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Add Equipment / Inspection Cycle Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah Alat / Pekerjaan Baru"
        subtitle={`Tahun kontrak: ${filters.year}`}
      >
        <form onSubmit={handleCreateEquipmentCycle} className="space-y-3 text-xs">
          {addError && (
            <div role="alert" className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-3 text-[#911B12] font-medium">
              {addError}
            </div>
          )}

          <div>
            <label htmlFor="add-eq-code" className="block font-medium text-slate-700 mb-1">
              No. Seri / Kode Alat *
            </label>
            <input
              id="add-eq-code"
              type="text"
              required
              value={addCode}
              onChange={(e) => setAddCode(e.target.value)}
              placeholder="Contoh: 6P1U22 atau FK-035"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono uppercase"
            />
          </div>

          <div>
            <label htmlFor="add-eq-type" className="block font-medium text-slate-700 mb-1">
              Jenis Alat *
            </label>
            <select
              id="add-eq-type"
              required
              value={addTypeId}
              onChange={(e) => setAddTypeId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              {(meta?.equipmentTypes || []).map((et) => (
                <option key={et.id} value={et.id}>
                  {et.name} ({et.bidang})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="add-eq-name" className="block font-medium text-slate-700 mb-1">
              Nama / Deskripsi Alat (Opsional)
            </label>
            <input
              id="add-eq-name"
              type="text"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
              placeholder="Kosongkan untuk otomatis mengikuti jenis & kode alat"
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>

          <div>
            <label htmlFor="add-eq-area" className="block font-medium text-slate-700 mb-1">
              Lokasi / Area *
            </label>
            <select
              id="add-eq-area"
              required
              value={addArea}
              onChange={(e) => setAddArea(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              {(meta?.areas || []).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
              <option value="__custom__">+ Tulis lokasi / area baru...</option>
            </select>
          </div>

          {addArea === '__custom__' && (
            <div>
              <label htmlFor="add-eq-custom-area" className="block font-medium text-slate-700 mb-1">
                Nama Lokasi / Area Baru *
              </label>
              <input
                id="add-eq-custom-area"
                type="text"
                required
                value={addCustomArea}
                onChange={(e) => setAddCustomArea(e.target.value)}
                placeholder="Contoh: Indarung VI / Packer Baru"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
          )}

          <div>
            <label htmlFor="add-eq-spec" className="block font-medium text-slate-700 mb-1">
              Spesifikasi (Opsional)
            </label>
            <input
              id="add-eq-spec"
              type="text"
              value={addSpec}
              onChange={(e) => setAddSpec(e.target.value)}
              placeholder="Contoh: 500 TPH / 15 Ton"
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={addSaving}
              className="px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white font-medium disabled:opacity-50"
            >
              {addSaving ? 'Menyimpan...' : 'Simpan Alat / Pekerjaan'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
