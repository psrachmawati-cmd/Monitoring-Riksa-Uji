import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CalendarDays,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  BrevetReminderItem,
  BrevetRemindersPayload,
  BrevetReminderStatus,
} from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatWibDateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { KpiCard } from '../components/ui/KpiCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, SkeletonTable, UnauthorizedState } from '../components/ui/States';
import { Modal } from '../components/ui/Overlay';

function addYearsToYmd(ymd: string, years: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? new Date(`${ymd}T00:00:00Z`) : new Date('2026-12-07T00:00:00Z');
  base.setUTCFullYear(base.getUTCFullYear() + years);
  return base.toISOString().slice(0, 10);
}

function formatCountdown(days: number): string {
  if (days < 0) return `Lewat ${Math.abs(days)} hari`;
  if (days === 0) return 'Berakhir hari ini';
  return `${days} hari lagi`;
}

export function BrevetReminderPage({
  filters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onNavigate: (path: string) => void;
}) {
  const { user, refreshMeta } = useAuth();
  const { pushToast } = useToast();

  const [data, setData] = useState<BrevetRemindersPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BrevetReminderStatus>('ALL');
  const [bidangFilter, setBidangFilter] = useState('ALL');

  // Modal state (Add or Renew/Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BrevetReminderItem | null>(null);
  const [formUserId, setFormUserId] = useState('');
  const [formBidang, setFormBidang] = useState('');
  const [formNumber, setFormNumber] = useState('');
  const [formValidFrom, setFormValidFrom] = useState('2025-01-01');
  const [formValidTo, setFormValidTo] = useState('2027-12-31');
  const [saving, setSaving] = useState(false);

  const canManage = user?.role === 'ADMIN' || user?.role === 'PM' || user?.role === 'KOORDINATOR';

  const loadData = useCallback(async () => {
    if (user?.role === 'KLIEN') return;
    setLoading(true);
    try {
      const res = await apiRequest<BrevetRemindersPayload>(`/api/brevet-reminders?year=${filters.year}`);
      setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [filters.year, user?.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (bidangFilter !== 'ALL' && item.bidang !== bidangFilter) return false;
      if (!q) return true;
      return (
        item.inspectorName.toLowerCase().includes(q) ||
        item.bidang.toLowerCase().includes(q) ||
        item.appointmentNumber.toLowerCase().includes(q)
      );
    });
  }, [data, search, statusFilter, bidangFilter]);

  const impactedRows = useMemo(() => {
    if (!data) return [];
    return data.items
      .filter((item) => item.affectedSchedules.length > 0)
      .flatMap((item) =>
        item.affectedSchedules.map((sch) => ({
          ...sch,
          brevetId: item.id,
          userId: item.userId,
          inspectorName: item.inspectorName,
          bidang: item.bidang,
          validTo: item.validTo,
          daysRemaining: item.daysRemaining,
        }))
      );
  }, [data]);

  if (user?.role === 'KLIEN') {
    return <UnauthorizedState message="Akun KLIEN tidak memiliki akses ke modul Reminder Brevet." />;
  }

  const openCreateModal = () => {
    setEditingItem(null);
    setFormUserId(data?.inspectors[0]?.id || '');
    setFormBidang(data?.bidangOptions[0] || 'Listrik');
    setFormNumber('');
    setFormValidFrom(data?.referenceDate || '2026-12-07');
    setFormValidTo(addYearsToYmd(data?.referenceDate || '2026-12-07', 2));
    setModalOpen(true);
  };

  const openEditModal = (item: BrevetReminderItem) => {
    setEditingItem(item);
    setFormUserId(item.userId);
    setFormBidang(item.bidang);
    setFormNumber(item.appointmentNumber);
    setFormValidFrom(item.validFrom);
    setFormValidTo(item.validTo);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const endpoint = editingItem ? `/api/brevet-reminders/${editingItem.id}` : '/api/brevet-reminders';
      const method = editingItem ? 'PUT' : 'POST';
      await apiRequest(endpoint, {
        method,
        body: JSON.stringify({
          userId: formUserId,
          bidang: formBidang,
          appointmentNumber: formNumber.trim(),
          validFrom: formValidFrom,
          validTo: formValidTo,
        }),
      });
      await Promise.all([loadData(), refreshMeta()]);
      pushToast({
        type: 'success',
        title: editingItem ? 'Masa berlaku brevet diperbarui' : 'Brevet inspektor ditambahkan',
        message: 'Validasi penjadwalan di Scheduling otomatis tersinkronisasi.',
      });
      setModalOpen(false);
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({
        type: 'error',
        title: apiErr?.message || 'Gagal menyimpan data brevet',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Reminder Masa Berlaku Brevet</h1>
          <p className="text-xs text-slate-500 mt-1">
            Pemantauan masa berlaku SKP/Brevet K3 inspektor yang terhubung langsung ke validasi penjadwalan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/scheduling')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Buka Scheduling</span>
          </button>

          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tambah Brevet</span>
            </button>
          )}
        </div>
      </div>

      {loading || !data ? (
        <SkeletonTable rows={6} />
      ) : (
        <>
          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="Total Brevet Inspektor" value={data.summary.total} />
            <KpiCard
              label="Kedaluwarsa (Terblokir)"
              value={data.summary.expired}
              tone={data.summary.expired > 0 ? 'danger' : 'success'}
            />
            <KpiCard
              label={`Segera Berakhir (≤ ${data.warningThresholdDays} Hari)`}
              value={data.summary.expiringSoon}
              tone={data.summary.expiringSoon > 0 ? 'warning' : 'success'}
            />
            <KpiCard
              label="Jadwal Aktif Terdampak"
              value={data.summary.affectedSchedules}
              tone={data.summary.affectedSchedules > 0 ? 'warning' : 'default'}
            />
          </div>

          {/* Filters */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari inspektor, bidang, atau nomor SKP..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#2F80C0]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BrevetReminderStatus)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
                aria-label="Filter status brevet"
              >
                <option value="ALL">Semua Status ({data.items.length})</option>
                <option value="EXPIRED">Kedaluwarsa ({data.summary.expired})</option>
                <option value="EXPIRING_SOON">Segera Berakhir ({data.summary.expiringSoon})</option>
                <option value="ACTIVE">Aktif ({data.summary.active})</option>
              </select>

              <select
                value={bidangFilter}
                onChange={(e) => setBidangFilter(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
                aria-label="Filter bidang brevet"
              >
                <option value="ALL">Semua Bidang</option>
                {data.bidangOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Brevet Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            {filteredItems.length === 0 ? (
              <EmptyState
                title="Tidak ada data brevet"
                description="Sesuaikan filter pencarian atau tambahkan brevet inspektor baru."
              />
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 text-left font-semibold">Inspektor</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Bidang & Nomor SKP</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Masa Berlaku</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Sisa Hari</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Koneksi Scheduling</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{item.inspectorName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">{item.inspectorUsername}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{item.bidang}</p>
                        <p className="text-[11px] font-mono text-slate-500">{item.appointmentNumber}</p>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <span>{item.validFrom}</span>
                        <span className="text-slate-400 mx-1">s.d.</span>
                        <span className="font-semibold text-slate-900">{item.validTo}</span>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold tabular-nums whitespace-nowrap">
                        <span
                          className={
                            item.status === 'EXPIRED'
                              ? 'text-[#911B12]'
                              : item.status === 'EXPIRING_SOON'
                              ? 'text-[#8F5B12]'
                              : 'text-[#1F5C41]'
                          }
                        >
                          {formatCountdown(item.daysRemaining)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-slate-800 tabular-nums">
                          {item.activeScheduleCount} jadwal aktif
                          {item.affectedScheduleCount > 0 && (
                            <span className="text-[#8F5B12] font-semibold">
                              {' '}
                              · {item.affectedScheduleCount} perlu perhatian
                            </span>
                          )}
                        </p>
                        {item.schedulingBlocked ? (
                          <p className="text-[11px] text-[#911B12]">
                            Penjadwalan baru diblokir hingga brevet diperpanjang
                          </p>
                        ) : item.affectedSchedules.length > 0 ? (
                          <p className="text-[11px] text-slate-500 truncate max-w-[260px]">
                            Alat: {item.affectedSchedules.slice(0, 3).map((s) => s.equipmentCode).join(', ')}
                            {item.affectedSchedules.length > 3 ? ` +${item.affectedSchedules.length - 3} lainnya` : ''}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-400">Siap dijadwalkan</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={
                            item.status === 'EXPIRED'
                              ? 'danger'
                              : item.status === 'EXPIRING_SOON'
                              ? 'warning'
                              : 'success'
                          }
                          label={
                            item.status === 'EXPIRED'
                              ? 'Kedaluwarsa'
                              : item.status === 'EXPIRING_SOON'
                              ? 'Segera Berakhir'
                              : 'Aktif'
                          }
                          compact
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/scheduling?inspectorId=${encodeURIComponent(item.userId)}`)}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium text-slate-700"
                          >
                            Lihat di Scheduling
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#123B63] hover:bg-[#0F3152] text-white font-medium"
                            >
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              <span>Perpanjang</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Directly Connected Active Schedules Impact Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#B7791F]" aria-hidden="true" />
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Jadwal Aktif Terkait Brevet Kedaluwarsa / Segera Berakhir
                </h2>
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">
                Cut-off referensi: {data.referenceDate}
              </span>
            </div>

            {impactedRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Seluruh jadwal aktif saat ini aman tanpa benturan masa berlaku brevet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="px-4 py-2.5 text-left font-semibold">Kode Alat</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Area & Bidang</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Inspektor</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Jadwal Rencana (WIB)</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Batas Brevet</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Tindak Lanjut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {impactedRows.map((row) => (
                      <tr key={`${row.brevetId}-${row.scheduleId}`} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/cycles/${row.cycleId}`)}
                            className="font-mono font-semibold text-[#123B63] hover:underline"
                          >
                            {row.equipmentCode}
                          </button>
                          <p className="text-[11px] text-slate-500 truncate max-w-[200px]">{row.equipmentName}</p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {row.area} · {row.bidang}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{row.inspectorName}</td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatWibDateTime(row.plannedStart)}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              row.conflictType === 'EXPIRED_BEFORE_SCHEDULE'
                                ? 'text-[#911B12] font-semibold'
                                : 'text-[#8F5B12] font-semibold'
                            }
                          >
                            {row.validTo}
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            {row.conflictType === 'EXPIRED_BEFORE_SCHEDULE'
                              ? 'Lewat sebelum jadwal'
                              : formatCountdown(row.daysRemaining)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onNavigate(`/scheduling?inspectorId=${encodeURIComponent(row.userId)}`)}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium text-slate-700"
                          >
                            Atur di Scheduling
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal Add / Renew Brevet */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingItem ? `Perpanjang Brevet · ${editingItem.inspectorName}` : 'Tambah Brevet SKP Inspektor'}
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Inspektor</label>
            <select
              value={formUserId}
              onChange={(e) => setFormUserId(e.target.value)}
              disabled={Boolean(editingItem)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
              required
            >
              {(data?.inspectors || []).map((insp) => (
                <option key={insp.id} value={insp.id}>
                  {insp.fullName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Bidang Kompetensi</label>
            <select
              value={formBidang}
              onChange={(e) => setFormBidang(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              required
            >
              {(data?.bidangOptions || []).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Nomor SKP / Brevet</label>
            <input
              type="text"
              value={formNumber}
              onChange={(e) => setFormNumber(e.target.value)}
              placeholder="Contoh: SKP-K3-UMU-2026-033"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Berlaku Dari</label>
              <input
                type="date"
                value={formValidFrom}
                onChange={(e) => setFormValidFrom(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                required
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Berlaku Sampai</label>
              <input
                type="date"
                value={formValidTo}
                onChange={(e) => setFormValidTo(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
                required
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-slate-500">Perpanjang cepat:</span>
            {[1, 2, 3].map((yrs) => (
              <button
                key={yrs}
                type="button"
                onClick={() => setFormValidTo(addYearsToYmd(formValidTo, yrs))}
                className="px-2 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 font-medium text-slate-700"
              >
                +{yrs} Tahun
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white font-medium disabled:opacity-50"
            >
              <Award className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Menyimpan...' : 'Simpan & Sinkron Scheduling'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
