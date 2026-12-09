import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  ArrowRightLeft,
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Upload,
  Wifi,
} from 'lucide-react';
import {
  Equipment,
  FindingRecord,
  FindingStatus,
  InspectionCycle,
  ReportJobRecord,
  TaskRecord,
  YoYEquipmentComparison,
} from '../../shared/types';
import { apiRequest, getAuthToken } from '../lib/api';
import { formatWibDate, formatWibDateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { EmptyState, SkeletonTable, UnauthorizedState } from '../components/ui/States';
import { StageStatusBadge, StatusBadge } from '../components/ui/StatusBadge';
import { Drawer, Modal } from '../components/ui/Overlay';

// ==========================================
// 1. MY TASKS + QR QUICK LOOKUP + OFFLINE SYNC
// ==========================================
export function TasksPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [scope, setScope] = useState<'mine' | 'team'>('mine');
  const [loading, setLoading] = useState(true);

  const [qrInput, setQrInput] = useState('');
  const [qrResult, setQrResult] = useState<{ equipment: Equipment; activeCycle: InspectionCycle | null } | null>(null);
  const [offlineCount, setOfflineCount] = useState(() => {
    try {
      const raw = localStorage.getItem('dmru_offline_queue');
      return raw ? (JSON.parse(raw) as unknown[]).length : 0;
    } catch {
      return 0;
    }
  });

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<TaskRecord[]>(`/api/tasks?status=${statusFilter}&scope=${scope}`);
      setTasks(res.data);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, scope]);

  useEffect(() => {
    if (user?.role !== 'KLIEN') loadTasks();
  }, [loadTasks, user?.role]);

  if (user?.role === 'KLIEN') {
    return <UnauthorizedState message="KLIEN tidak memiliki antrean tugas operasional." />;
  }

  const toggleDone = async (t: TaskRecord) => {
    const next = t.status === 'COMPLETED' ? 'OPEN' : 'COMPLETED';
    await apiRequest(`/api/tasks/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    pushToast({ type: 'success', title: next === 'COMPLETED' ? 'Tugas diselesaikan' : 'Tugas dibuka kembali' });
    loadTasks();
  };

  const handleQrLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrInput.trim()) return;
    try {
      const res = await apiRequest<NonNullable<typeof qrResult>>(
        `/api/equipment/by-qr/${encodeURIComponent(qrInput.trim())}`
      );
      setQrResult(res.data);
    } catch (err) {
      setQrResult(null);
      pushToast({ type: 'error', title: 'Pencarian QR gagal', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleSyncOffline = async () => {
    try {
      const raw = localStorage.getItem('dmru_offline_queue');
      const items = raw ? (JSON.parse(raw) as unknown[]) : [];
      if (!items.length) return;
      const res = await apiRequest<{ results: Array<{ status: string }> }>('/api/sync/batch', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      const synced = res.data.results.filter((r) => r.status === 'SYNCED').length;
      localStorage.removeItem('dmru_offline_queue');
      setOfflineCount(0);
      pushToast({ type: 'success', title: `Sinkronisasi selesai (${synced}/${items.length} berhasil)` });
      loadTasks();
    } catch (err) {
      pushToast({ type: 'error', title: 'Sinkronisasi gagal', message: err instanceof Error ? err.message : '' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">My Tasks & Akses Lapangan</h1>
          <p className="text-xs text-slate-600 mt-1">
            Daftar tugas revisi, tindak lanjut temuan, serta scan/lookup QR alat untuk inspeksi cepat.
          </p>
        </div>
        {(user?.role === 'PM' || user?.role === 'ADMIN' || user?.role === 'KOORDINATOR') && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 text-xs">
            <button
              type="button"
              onClick={() => setScope('mine')}
              className={`px-3 py-1.5 rounded-md font-medium ${scope === 'mine' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
            >
              Tugas Saya
            </button>
            <button
              type="button"
              onClick={() => setScope('team')}
              className={`px-3 py-1.5 rounded-md font-medium ${scope === 'team' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
            >
              Seluruh Tim
            </button>
          </div>
        )}
      </div>

      {/* Offline Queue Banner */}
      {offlineCount > 0 && (
        <div className="rounded-xl border border-[#B7791F]/40 bg-[#B7791F]/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#8F5B12]">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4" />
            <span>Terdapat {offlineCount} data inspeksi offline siap disinkronkan dengan kunci idempotensi.</span>
          </div>
          <button
            type="button"
            onClick={handleSyncOffline}
            className="px-3 py-1.5 rounded-lg bg-[#123B63] text-white font-medium"
          >
            Sinkronkan Sekarang
          </button>
        </div>
      )}

      {/* QR Token Quick Lookup Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
        <form onSubmit={handleQrLookup} className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-[#123B63] mr-2">
            <QrCode className="w-4 h-4" />
            <span>Scan / Cari Token QR atau Kode Alat:</span>
          </div>
          <input
            type="text"
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
            placeholder="Contoh: QR-BC001 atau PP-001"
            className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 font-mono"
          />
          <button type="submit" className="px-4 h-9 rounded-lg bg-[#123B63] text-white font-medium">
            Buka Alat
          </button>
        </form>

        {qrResult && (
          <div className="p-3 rounded-lg border border-[#2E7D5B]/30 bg-[#2E7D5B]/5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono font-semibold text-[#123B63]">
                {qrResult.equipment.code} ({qrResult.equipment.qrToken})
              </p>
              <p className="text-slate-700">
                {qrResult.equipment.name} · {qrResult.equipment.area}
              </p>
            </div>
            {qrResult.activeCycle && (
              <button
                type="button"
                onClick={() => onNavigate(`/cycles/${qrResult.activeCycle!.id}`)}
                className="px-3.5 py-1.5 rounded-lg bg-[#2E7D5B] text-white font-medium"
              >
                Buka Form Inspeksi ({qrResult.activeCycle.contractYear})
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex gap-1 p-1 rounded-lg bg-slate-200/70 w-fit text-xs">
        {[
          { key: 'OPEN', label: 'Open' },
          { key: 'OVERDUE', label: 'Overdue' },
          { key: 'COMPLETED', label: 'Completed' },
          { key: 'ALL', label: 'Semua' },
        ].map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStatusFilter(s.key)}
            className={`px-3 py-1.5 rounded-md font-medium ${statusFilter === s.key ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonTable rows={5} />
      ) : tasks.length === 0 ? (
        <EmptyState title="Tidak ada tugas" description="Tidak ada tugas pada filter status ini." />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {tasks.map((t) => (
            <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <StatusBadge
                    tone={t.priority === 'CRITICAL' || t.priority === 'HIGH' ? 'danger' : 'info'}
                    label={t.priority}
                    compact
                  />
                  <span className="text-sm font-semibold text-slate-900">{t.title}</span>
                </div>
                <p className="text-xs text-slate-600">{t.description}</p>
                <p className="text-[11px] text-slate-400">
                  PIC: {t.assigneeName} · Batas: {formatWibDate(t.dueDate)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {t.cycleId && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/cycles/${t.cycleId}`)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Buka Cycle
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleDone(t)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    t.status === 'COMPLETED' ? 'bg-slate-100 text-slate-700' : 'bg-[#2E7D5B] text-white hover:bg-[#236348]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t.status === 'COMPLETED' ? 'Selesai' : 'Tandai Selesai'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ==========================================
// 2. EQUIPMENT MASTER, QR LABEL & REPLACEMENT
// ==========================================
export function EquipmentPage({
  filters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [equipments, setEquipments] = useState<Equipment[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [historyEq, setHistoryEq] = useState<{
    equipment: Equipment;
    relatedEquipments: Equipment[];
    cycles: InspectionCycle[];
    findings: FindingRecord[];
  } | null>(null);

  const [qrLabelEq, setQrLabelEq] = useState<Equipment | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<Equipment | null>(null);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [replaceReason, setReplaceReason] = useState('');

  // Import Wizard
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'code,name,equipmentTypeName,area,spec\nBC-901,Belt Conveyor Ekspansi,Belt Conveyor,Produksi A,500 TPH\nOC-902,Overhead Crane Gudang,Overhead Crane,Warehouse,15 Ton'
  );
  const [importPreview, setImportPreview] = useState<{
    totalRows: number;
    validCount: number;
    errorCount: number;
    rows: Array<{ rowNumber: number; code: string; name: string; equipmentTypeName: string; valid: boolean; errors: string[] }>;
  } | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<Equipment[]>(
        `/api/equipment?page=${page}&pageSize=25&search=${encodeURIComponent(search)}`
      );
      setEquipments(res.data);
      setTotal(res.meta.total);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openHistory = async (eqId: string) => {
    const res = await apiRequest<NonNullable<typeof historyEq>>(`/api/equipment/${eqId}/history`);
    setHistoryEq(res.data);
  };

  const handleGenerateCycles = async () => {
    try {
      const res = await apiRequest<{ year: number; created: number; skipped: number }>(
        `/api/contract-years/${filters.year}/generate-cycles`,
        { method: 'POST' }
      );
      pushToast({
        type: 'success',
        title: `Generate Cycle ${res.data.year} selesai`,
        message: `${res.data.created} dibuat, ${res.data.skipped} sudah ada (idempoten).`,
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal generate cycle', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleReplaceEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTarget) return;
    try {
      await apiRequest(`/api/equipment/${replaceTarget.id}/replace`, {
        method: 'POST',
        body: JSON.stringify({
          newCode,
          newName,
          reason: replaceReason,
          date: '2026-12-07',
        }),
      });
      pushToast({ type: 'success', title: `Penggantian alat ${replaceTarget.code} → ${newCode.toUpperCase()} dipetakan` });
      setReplaceTarget(null);
      setNewCode('');
      setNewName('');
      setReplaceReason('');
      setHistoryEq(null);
      loadList();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memetakan penggantian', message: err instanceof Error ? err.message : '' });
    }
  };

  const handlePreviewImport = async () => {
    try {
      const res = await apiRequest<NonNullable<typeof importPreview>>('/api/equipment/import/preview', {
        method: 'POST',
        body: JSON.stringify({ csvText }),
      });
      setImportPreview(res.data);
    } catch (err) {
      pushToast({ type: 'error', title: 'Preview gagal', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleCommitImport = async () => {
    try {
      const res = await apiRequest<{ importedCount: number }>('/api/equipment/import/commit', {
        method: 'POST',
        body: JSON.stringify({ csvText }),
      });
      pushToast({ type: 'success', title: `${res.data.importedCount} alat berhasil diimport` });
      setImportOpen(false);
      setImportPreview(null);
      loadList();
    } catch (err) {
      pushToast({ type: 'error', title: 'Commit gagal', message: err instanceof Error ? err.message : '' });
    }
  };

  const canAdminOrPm = user?.role === 'ADMIN' || user?.role === 'PM';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Master Equipment, QR & Multi-Year Cycle</h1>
          <p className="text-xs text-slate-600 mt-1">
            Identitas fisik alat lintas tahun ({total} unit terdaftar). Klik baris untuk melihat timeline 2024–2026,
            cetak label QR, atau petakan penggantian alat.
          </p>
        </div>

        {canAdminOrPm && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <Upload className="w-4 h-4" />
              <span>Import CSV</span>
            </button>
            <button
              type="button"
              onClick={handleGenerateCycles}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] text-white text-xs font-medium"
            >
              <Cpu className="w-4 h-4" />
              <span>Generate Cycle {filters.year}</span>
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-center justify-between gap-3">
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Cari kode, nama alat, atau QR token..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs"
          />
        </div>
        <span className="text-xs font-mono text-slate-500">Total master: {total}</span>
      </div>

      {loading ? (
        <SkeletonTable rows={6} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Kode & Token QR</th>
                <th className="px-4 py-2.5 text-left font-semibold">Nama & Spesifikasi</th>
                <th className="px-4 py-2.5 text-left font-semibold">Jenis & Bidang</th>
                <th className="px-4 py-2.5 text-left font-semibold">Area</th>
                <th className="px-4 py-2.5 text-left font-semibold">Grade 24/25/26</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {equipments.map((eq) => (
                <tr key={eq.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 cursor-pointer" onClick={() => openHistory(eq.id)}>
                    <p className="font-mono font-semibold text-[#123B63]">{eq.code}</p>
                    <p className="text-[10px] font-mono text-slate-400">{eq.qrToken}</p>
                  </td>
                  <td className="px-4 py-2.5 cursor-pointer" onClick={() => openHistory(eq.id)}>
                    <p className="font-medium text-slate-900">{eq.name}</p>
                    <p className="text-[11px] text-slate-500">{eq.spec}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    <span>{eq.equipmentTypeName}</span>
                    <span className="text-slate-400"> · {eq.bidang}</span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{eq.area}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">
                    {eq.grade2024 || '·'} / {eq.grade2025 || '·'} / {eq.grade2026 || '·'}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={eq.status === 'ACTIVE' ? 'success' : eq.status === 'REPLACED' ? 'warning' : 'neutral'}
                      label={eq.status}
                      compact
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setQrLabelEq(eq)}
                      className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <QrCode className="w-3 h-3" />
                      <span>QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openHistory(eq.id)}
                      className="font-medium text-[#176B87] hover:underline"
                    >
                      Timeline
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
            <span className="font-mono">Halaman {page}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page * 25 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Multi-year Equipment History Drawer */}
      <Drawer
        open={Boolean(historyEq)}
        onClose={() => setHistoryEq(null)}
        title={`Riwayat Lintas Tahun · ${historyEq?.equipment.code || ''}`}
        subtitle={historyEq?.equipment.name}
      >
        {historyEq && (
          <div className="space-y-4 text-xs">
            {canAdminOrPm && historyEq.equipment.status === 'ACTIVE' && (
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <span>Alat diganti unit baru / berubah kode?</span>
                <button
                  type="button"
                  onClick={() => {
                    setReplaceTarget(historyEq.equipment);
                    setNewName(historyEq.equipment.name);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#123B63] text-white font-medium"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Petakan Penggantian</span>
                </button>
              </div>
            )}

            {historyEq.relatedEquipments.length > 1 && (
              <div className="p-3 rounded-lg border border-[#2F80C0]/30 bg-[#2F80C0]/5">
                <p className="font-semibold text-[#123B63]">Rantai Penggantian Alat (replacedById)</p>
                {historyEq.relatedEquipments.map((re) => (
                  <p key={re.id} className="mt-1 font-mono">
                    {re.code} ({re.status}) {re.replaceReason ? `— ${re.replaceReason}` : ''}
                  </p>
                ))}
              </div>
            )}

            <div>
              <h3 className="font-semibold text-slate-900 mb-2">Cycle per Tahun Kontrak</h3>
              <div className="space-y-2">
                {historyEq.cycles.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onNavigate(`/cycles/${c.id}`)}
                    className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-[#2F80C0] flex items-center justify-between"
                  >
                    <div>
                      <p className="font-mono font-semibold text-[#123B63]">
                        {c.equipmentCode} · Tahun {c.contractYear}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {c.isBackfilled ? 'Data Backfill' : 'Operasional Aktif'} · Progres {c.progressPct}%
                      </p>
                    </div>
                    <StageStatusBadge stage={c.currentStage} compact />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* QR Label Preview Modal */}
      <Modal open={Boolean(qrLabelEq)} onClose={() => setQrLabelEq(null)} title="Pratinjau Label QR Aset Riksa Uji">
        {qrLabelEq && (
          <div className="space-y-4 text-xs">
            <div className="border-2 border-slate-900 rounded-xl p-5 flex items-center gap-4 bg-white">
              <div className="w-24 h-24 rounded-lg border border-slate-300 bg-slate-50 flex flex-col items-center justify-center shrink-0">
                <QrCode className="w-16 h-16 text-[#123B63]" />
              </div>
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                  PT SEMEN PADANG · RIKSA UJI K3
                </p>
                <p className="font-mono text-lg font-bold text-[#123B63]">{qrLabelEq.code}</p>
                <p className="font-semibold text-slate-900 truncate">{qrLabelEq.name}</p>
                <p className="text-slate-600">
                  {qrLabelEq.equipmentTypeName} · Area {qrLabelEq.area}
                </p>
                <p className="font-mono text-[11px] text-slate-500">Token: {qrLabelEq.qrToken}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Label</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Replace Equipment Modal */}
      <Modal
        open={Boolean(replaceTarget)}
        onClose={() => setReplaceTarget(null)}
        title={`Petakan Penggantian Alat · ${replaceTarget?.code || ''}`}
        subtitle="Alat lama ditandai REPLACED (riwayat tetap tersambung), dan cycle baru dibuat untuk tahun berjalan."
      >
        {replaceTarget && (
          <form onSubmit={handleReplaceEquipment} className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kode Alat Pengganti (Baru)</label>
              <input
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Contoh: BC-301-NEW"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Alat Baru</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Alasan Penggantian</label>
              <textarea
                rows={2}
                required
                value={replaceReason}
                onChange={(e) => setReplaceReason(e.target.value)}
                placeholder="Contoh: Penggantian unit baru pasca overhaul 2026"
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReplaceTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300">
                Batal
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
                Simpan Pemetaan Penggantian
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Import CSV Wizard Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Master Alat (CSV)"
        subtitle="Preview memvalidasi setiap baris tanpa mengubah database sebelum Anda menekan Commit."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3 text-xs">
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setImportPreview(null);
            }}
            className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-[11px]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handlePreviewImport}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white font-medium"
            >
              Preview & Validasi
            </button>
            {importPreview && importPreview.errorCount === 0 && (
              <button
                type="button"
                onClick={handleCommitImport}
                className="px-3.5 py-2 rounded-lg bg-[#2E7D5B] text-white font-medium"
              >
                Commit {importPreview.validCount} Alat
              </button>
            )}
          </div>

          {importPreview && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex justify-between font-semibold">
                <span>Total: {importPreview.totalRows}</span>
                <span className="text-[#1F5C41]">Valid: {importPreview.validCount}</span>
                <span className="text-[#911B12]">Error: {importPreview.errorCount}</span>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                {importPreview.rows.map((r) => (
                  <div key={r.rowNumber} className="p-2.5 flex justify-between gap-2">
                    <span className="font-mono">
                      Baris {r.rowNumber}: {r.code} ({r.equipmentTypeName})
                    </span>
                    <span className={r.valid ? 'text-[#1F5C41]' : 'text-[#911B12]'}>
                      {r.valid ? 'OK' : r.errors.join(' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

// ==========================================
// 3. FINDINGS TRACKER
// ==========================================
export function FindingsPage({
  filters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [findings, setFindings] = useState<FindingRecord[]>([]);
  const [sevFilter, setSevFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadFindings = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (sevFilter) qs.set('severity', sevFilter);
      const res = await apiRequest<FindingRecord[]>(`/api/findings?${qs.toString()}`);
      setFindings(res.data);
    } finally {
      setLoading(false);
    }
  }, [sevFilter]);

  useEffect(() => {
    if (user?.role !== 'KLIEN') loadFindings();
  }, [loadFindings, user?.role]);

  if (user?.role === 'KLIEN') {
    return <UnauthorizedState message="Role KLIEN tidak memiliki akses ke tracker temuan internal." />;
  }

  const updateStatus = async (id: string, status: FindingStatus) => {
    await apiRequest(`/api/findings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    pushToast({ type: 'success', title: `Status temuan diubah ke ${status}` });
    loadFindings();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Findings Tracker</h1>
          <p className="text-xs text-slate-600 mt-1">
            Pemantauan temuan teknis lintas tahun, kategori temuan, relasi berulang (recurringOfId), dan carry-over.
          </p>
        </div>
        <select
          value={sevFilter}
          onChange={(e) => setSevFilter(e.target.value)}
          className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
        >
          <option value="">Semua Severity ({filters.year} & Historis)</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
      </div>

      {loading ? (
        <SkeletonTable rows={5} />
      ) : findings.length === 0 ? (
        <EmptyState title="Tidak ada temuan" description="Belum ada temuan pada filter ini." />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Alat & Tahun</th>
                <th className="px-4 py-2.5 text-left font-semibold">Severity & Kategori</th>
                <th className="px-4 py-2.5 text-left font-semibold">Temuan & Rekomendasi</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {findings.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/cycles/${f.cycleId}`)}
                      className="font-mono font-semibold text-[#123B63] hover:underline"
                    >
                      {f.equipmentCode}
                    </button>
                    <p className="text-[11px] text-slate-500">
                      Tahun {f.contractYear} · {f.area}
                    </p>
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={f.severity === 'CRITICAL' || f.severity === 'HIGH' ? 'danger' : 'warning'}
                      label={f.severity}
                      compact
                    />
                    <p className="text-[11px] text-slate-500 mt-1">{f.category}</p>
                  </td>
                  <td className="px-4 py-2.5 max-w-md">
                    <p className="font-medium text-slate-900">{f.description}</p>
                    <p className="text-[11px] text-slate-600 mt-0.5">Rekomendasi: {f.recommendation}</p>
                    {f.recurringOfId && (
                      <p className="text-[11px] text-[#8F5B12] font-medium mt-0.5 flex items-center gap-1">
                        <AlertOctagon className="w-3 h-3" />
                        <span>Terkait temuan berulang: {f.recurringOfId}</span>
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={f.status === 'CLOSED' ? 'success' : f.status === 'CARRIED_OVER' ? 'warning' : 'info'}
                      label={f.status}
                      compact
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    {f.status !== 'CLOSED' && f.status !== 'CARRIED_OVER' && (
                      <>
                        <button
                          type="button"
                          onClick={() => updateStatus(f.id, 'CARRIED_OVER')}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                        >
                          Carry Over
                        </button>
                        <button
                          type="button"
                          onClick={() => updateStatus(f.id, 'CLOSED')}
                          className="px-2.5 py-1 rounded bg-[#2E7D5B] text-white font-medium"
                        >
                          Tutup
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 4. PERBANDINGAN MULTI-TAHUN (YOY COMPARISON)
// ==========================================
export function YoYComparisonPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [rows, setRows] = useState<YoYEquipmentComparison[]>([]);
  const [search, setSearch] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadYoY = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (onlyAttention) qs.set('onlyAttention', 'true');
      const res = await apiRequest<YoYEquipmentComparison[]>(`/api/diagnostics/yoy?${qs.toString()}`);
      setRows(res.data);
    } finally {
      setLoading(false);
    }
  }, [search, onlyAttention]);

  useEffect(() => {
    loadYoY();
  }, [loadYoY]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">Perbandingan Multi-Tahun (YoY 2024–2026)</h1>
        <p className="text-xs text-slate-600 mt-1">
          Evaluasi tren kondisi (Grade A–D), delta tahanan pembumian (PP), temuan berulang, dan peralatan yang belum
          terpetakan ke tahun kontrak aktif.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode alat, jenis, atau area..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300"
          />
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-700">
          <input
            type="checkbox"
            checked={onlyAttention}
            onChange={(e) => setOnlyAttention(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Hanya yang perlu perhatian (DX-Y01 s.d. DX-Y04)</span>
        </label>
      </div>

      {loading ? (
        <SkeletonTable rows={6} />
      ) : rows.length === 0 ? (
        <EmptyState title="Tidak ada data YoY" description="Tidak ada peralatan yang cocok dengan filter." />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Kode & Nama Alat</th>
                <th className="px-4 py-2.5 text-center font-semibold">2024</th>
                <th className="px-4 py-2.5 text-center font-semibold">2025</th>
                <th className="px-4 py-2.5 text-center font-semibold">2026</th>
                <th className="px-4 py-2.5 text-left font-semibold">Tren Grade</th>
                <th className="px-4 py-2.5 text-left font-semibold">Parameter Ukur / Delta</th>
                <th className="px-4 py-2.5 text-left font-semibold">Catatan Perhatian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.equipmentId} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      disabled={!r.activeCycleId}
                      onClick={() => r.activeCycleId && onNavigate(`/cycles/${r.activeCycleId}`)}
                      className="font-mono font-semibold text-[#123B63] hover:underline disabled:no-underline"
                    >
                      {r.equipmentCode}
                    </button>
                    <p className="text-[11px] text-slate-500">
                      {r.equipmentTypeName} · {r.area}
                    </p>
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono font-semibold">{r.grade2024 || '—'}</td>
                  <td className="px-4 py-2.5 text-center font-mono font-semibold">{r.grade2025 || '—'}</td>
                  <td className="px-4 py-2.5 text-center font-mono font-semibold text-[#123B63]">
                    {r.grade2026 || '—'}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={
                        r.trend === 'MEMBAIK'
                          ? 'success'
                          : r.trend === 'MENURUN'
                          ? 'danger'
                          : r.trend === 'STABIL'
                          ? 'info'
                          : 'neutral'
                      }
                      label={r.trend}
                      compact
                    />
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">
                    {r.metricLabel ? (
                      <div>
                        <span>
                          {r.value2025 ?? '—'} → {r.value2026 ?? '—'} {r.metricUnit}
                        </span>
                        {r.pctChange25to26 !== null && (
                          <span className="block text-[11px] text-slate-500">
                            Delta: {r.pctChange25to26 > 0 ? `+${r.pctChange25to26}%` : `${r.pctChange25to26}%`}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.attentionReason ? (
                      <span className="text-[#911B12] font-medium">{r.attentionReason}</span>
                    ) : (
                      <span className="text-[#1F5C41]">Normal</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 5. REPORTS BUILDER & HANDOVER PACKAGES
// ==========================================
const REPORT_TYPE_LABELS: Array<{ value: ReportJobRecord['type']; label: string }> = [
  { value: 'REKAP_PROGRES', label: '1. Rekap Progres Kontrak & Status Tahapan' },
  { value: 'LAPORAN_DIAGNOSTIK', label: '2. Laporan Diagnostik & Alert Aktif' },
  { value: 'REKAP_JADWAL', label: '3. Rekap Jadwal & Schedule Adherence' },
  { value: 'PERBANDINGAN_YOY', label: '4. Perbandingan Multi-Tahun (YoY 2024–2026)' },
  { value: 'REKAP_DOKUMEN', label: '5. Rekap Register Dokumen & Kelengkapan' },
  { value: 'REKAP_TEMUAN', label: '6. Rekap Temuan Teknis & Rekomendasi' },
  { value: 'PAKET_HANDOVER', label: '7. Paket Handover Akhir (Daftar Alat + Dokumen FINAL + SUKET)' },
];

export function ReportsPage({ filters }: { filters: GlobalFilters }) {
  const { pushToast } = useToast();
  const [jobs, setJobs] = useState<ReportJobRecord[]>([]);
  const [reportType, setReportType] = useState<ReportJobRecord['type']>('REKAP_PROGRES');
  const [format, setFormat] = useState<ReportJobRecord['format']>('CSV_EXCEL');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadJobs = useCallback(async () => {
    const res = await apiRequest<ReportJobRecord[]>('/api/reports');
    setJobs(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    const hasPending = jobs.some((j) => j.status === 'QUEUED' || j.status === 'PROCESSING');
    if (!hasPending) return;
    const timer = setTimeout(loadJobs, 700);
    return () => clearTimeout(timer);
  }, [jobs, loadJobs]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          type: reportType,
          format,
          year: filters.year,
          filtersSummary: `Tahun ${filters.year} · Seluruh Area`,
        }),
      });
      pushToast({ type: 'success', title: 'Report job dimasukkan ke antrean' });
      await loadJobs();
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadReport = async (job: ReportJobRecord) => {
    try {
      const res = await fetch(`/api/reports/${job.id}/download`, {
        headers: { Authorization: `Bearer ${getAuthToken() || ''}` },
      });
      if (!res.ok) throw new Error('Gagal mengunduh file laporan.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${job.type}_${job.year}.${job.format === 'HTML_PRINT' ? 'html' : 'csv'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      pushToast({ type: 'error', title: 'Gagal mengunduh file laporan' });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">Reports & Paket Handover</h1>
        <p className="text-xs text-slate-600 mt-1">
          Pembuatan 7 jenis laporan standar & Paket Handover Multi-Tahun (CSV Excel atau HTML Print Siap Cetak).
        </p>
      </div>

      <form
        onSubmit={handleGenerate}
        className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-end gap-4"
      >
        <div className="flex-1 min-w-[260px]">
          <label className="block text-xs font-medium text-slate-700 mb-1">Jenis Laporan</label>
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportJobRecord['type'])}
            className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
          >
            {REPORT_TYPE_LABELS.map((rt) => (
              <option key={rt.value} value={rt.value}>
                {rt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="w-44">
          <label className="block text-xs font-medium text-slate-700 mb-1">Format Output</label>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as ReportJobRecord['format'])}
            className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
          >
            <option value="CSV_EXCEL">CSV (Excel UTF-8)</option>
            <option value="HTML_PRINT">HTML Print Siap PDF</option>
          </select>
        </div>
        <div className="text-xs text-slate-600">
          <p className="font-medium text-slate-800">Tahun Kontrak:</p>
          <p className="font-mono font-semibold text-[#123B63]">{filters.year}</p>
        </div>
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-2 px-4 h-9 rounded-lg bg-[#123B63] text-white text-xs font-medium disabled:opacity-50"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>{creating ? 'Mengantrekan...' : 'Buat Laporan'}</span>
        </button>
      </form>

      {loading ? (
        <SkeletonTable rows={4} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Histori Report Job</h2>
            <button type="button" onClick={loadJobs} className="text-xs text-[#176B87] hover:underline inline-flex items-center gap-1">
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Laporan</th>
                <th className="px-4 py-2.5 text-left font-semibold">Format & Parameter</th>
                <th className="px-4 py-2.5 text-left font-semibold">Pembuat & Waktu</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status Job</th>
                <th className="px-4 py-2.5 text-right font-semibold">Unduh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#123B63]">{j.type}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {j.format} · {j.filtersSummary} ({j.rowCount} baris)
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {j.createdByName} · {formatWibDateTime(j.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      tone={j.status === 'COMPLETED' ? 'success' : j.status === 'FAILED' ? 'danger' : 'warning'}
                      label={j.status}
                      compact
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {j.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => handleDownloadReport(j)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                      >
                        <Download className="w-3 h-3" />
                        <span>Unduh</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
