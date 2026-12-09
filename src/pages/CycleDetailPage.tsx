import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  Flag,
  History,
  Info,
  Link2,
  MessageSquare,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  AllowedTransitionOption,
  ChecklistItemRecord,
  DeliverableItemRecord,
  DiagnosticAlertRecord,
  DiscussionComment,
  DocumentCategory,
  DocumentRecord,
  DOCUMENT_CATEGORY_LABELS,
  Equipment,
  FINDING_CATEGORIES,
  FindingRecord,
  FindingSeverity,
  InspectionCycle,
  MilestoneRecord,
  MilestoneType,
  PhotoCategory,
  PipelineStage,
  REASON_CODES,
  ReasonCode,
  STAGE_METADATA,
  ScheduleHistoryRecord,
  ScheduleRecord,
  StageHistoryRecord,
} from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatPercent, formatWibDate, formatWibDateTime, formatWibTimeRange, getMilestoneLabel } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getGoogleAccessToken, googleSignIn } from '../lib/googleWorkspaceAuth';
import { uploadFileToGoogleDrive } from '../lib/googleSheetsClient';
import { AgingStatusBadge, DocStatusBadge, StageStatusBadge, StatusBadge } from '../components/ui/StatusBadge';
import { Modal } from '../components/ui/Overlay';
import { ErrorState, SkeletonTable } from '../components/ui/States';

interface CycleCompleteness {
  cycleId: string;
  equipmentCode: string;
  photos: Array<{ category: PhotoCategory; required: number; actual: number; complete: boolean }>;
  hasDraft: boolean;
  hasFinalEditable: boolean;
  hasFinalPdf: boolean;
  finalComplete: boolean;
}

interface CycleDetailPayload {
  cycle: InspectionCycle;
  equipment: Equipment | null;
  multiYearCycles: InspectionCycle[];
  allowedTransitions: AllowedTransitionOption[];
  stageHistory: StageHistoryRecord[];
  schedules: ScheduleRecord[];
  scheduleHistory: ScheduleHistoryRecord[];
  completeness: CycleCompleteness;
  milestones: MilestoneRecord[];
  findings: FindingRecord[];
  documents: DocumentRecord[];
  checklists: ChecklistItemRecord[];
  deliverables: DeliverableItemRecord[];
  discussions: DiscussionComment[];
  alerts: DiagnosticAlertRecord[];
}

type TabKey =
  | 'ringkasan'
  | 'jadwal'
  | 'temuan'
  | 'dokumen'
  | 'milestone'
  | 'deliverable'
  | 'riwayat'
  | 'alerts'
  | 'diskusi';

export function CycleDetailPage({
  cycleId,
  onNavigate,
}: {
  cycleId: string;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [data, setData] = useState<CycleDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('ringkasan');

  // Finding state
  const [findingCategory, setFindingCategory] = useState<string>(FINDING_CATEGORIES[0]);
  const [findingDesc, setFindingDesc] = useState('');
  const [findingRec, setFindingRec] = useState('');
  const [findingSev, setFindingSev] = useState<FindingSeverity>('MEDIUM');
  const [findingDue, setFindingDue] = useState('2026-12-05');

  // Milestone form state (Stage 7-10 lightweight, no scan file)
  const [msType, setMsType] = useState<MilestoneType>('SUBMITTED_TO_AUTHORITY');
  const [msDate, setMsDate] = useState('2026-12-07');
  const [msNumber, setMsNumber] = useState('');
  const [msRecipient, setMsRecipient] = useState('');
  const [msExpiry, setMsExpiry] = useState('');
  const [msNotes, setMsNotes] = useState('');

  // Transition state
  const [transTarget, setTransTarget] = useState<PipelineStage | ''>('');
  const [transRemark, setTransRemark] = useState('');
  const [transReasonCode, setTransReasonCode] = useState<ReasonCode>('R01');
  const [transMsDate, setTransMsDate] = useState('2026-12-07');
  const [transMsNumber, setTransMsNumber] = useState('');
  const [transMsRecipient, setTransMsRecipient] = useState('');
  const [transMsExpiry, setTransMsExpiry] = useState('');

  const [commentText, setCommentText] = useState('');
  const [driveCat, setDriveCat] = useState<DocumentCategory>('LAP-DRAFT');
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [pendingDriveFile, setPendingDriveFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<CycleDetailPayload>(`/api/cycles/${cycleId}`);
      setData(res.data);

      if (res.data.allowedTransitions.length > 0) {
        setTransTarget(res.data.allowedTransitions[0].targetStage);
      }
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      setError({ message: apiErr?.message || 'Gagal memuat detail cycle.', code: apiErr?.code });
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transTarget) return;
    setSubmitting(true);
    const opt = data?.allowedTransitions.find((o) => o.targetStage === transTarget);
    try {
      await apiRequest(`/api/cycles/${cycleId}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          targetStage: transTarget,
          remark: transRemark,
          reasonCode: opt?.requiresReasonCode ? transReasonCode : undefined,
          milestonePayload: opt?.requiresMilestoneFields
            ? {
                date: transMsDate,
                number: transMsNumber,
                recipient: transMsRecipient,
                expiryDate: transMsExpiry || undefined,
                notes: transRemark,
              }
            : undefined,
        }),
      });
      pushToast({ type: 'success', title: 'Tahap berhasil diperbarui' });
      setTransRemark('');
      await loadDetail();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({
        type: 'error',
        title: apiErr?.message || 'Transisi gagal',
        message: apiErr?.details?.join(' · '),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/api/cycles/${cycleId}/milestones`, {
        method: 'POST',
        body: JSON.stringify({
          type: msType,
          date: msDate,
          number: msNumber,
          recipient: msRecipient,
          expiryDate: msExpiry || undefined,
          notes: msNotes,
        }),
      });
      pushToast({ type: 'success', title: 'Milestone tahap 7–10 dicatat (tanpa upload scan)' });
      setMsNumber('');
      setMsRecipient('');
      setMsNotes('');
      await loadDetail();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mencatat milestone', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/findings', {
        method: 'POST',
        body: JSON.stringify({
          cycleId,
          category: findingCategory,
          severity: findingSev,
          description: findingDesc,
          recommendation: findingRec,
          dueDate: findingDue,
        }),
      });
      setFindingDesc('');
      setFindingRec('');
      pushToast({ type: 'success', title: 'Temuan ditambahkan' });
      await loadDetail();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menambah temuan', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleChecklist = async (kind: 'checklist' | 'deliverable', id: string, status: 'DONE' | 'PENDING') => {
    try {
      await apiRequest(`/api/${kind}/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      pushToast({ type: 'success', title: 'Checklist diperbarui' });
      await loadDetail();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memperbarui item', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleLinkDriveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveUrlInput.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/cycles/${cycleId}/documents/link-drive`, {
        method: 'POST',
        body: JSON.stringify({
          category: driveCat,
          title: driveTitle.trim() || `${driveCat} ${data?.cycle.equipmentCode}`,
          driveUrl: driveUrlInput.trim(),
        }),
      });
      pushToast({ type: 'success', title: 'Link Google Drive berhasil ditautkan' });
      setDriveTitle('');
      setDriveUrlInput('');
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menautkan link Google Drive',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUploadToDrive = async () => {
    if (!pendingDriveFile) return;
    const file = pendingDriveFile;
    setPendingDriveFile(null);
    setSubmitting(true);
    try {
      let token = getGoogleAccessToken();
      if (!token) {
        const signInRes = await googleSignIn();
        token = signInRes?.accessToken || null;
      }
      if (!token) {
        throw new Error('Silakan masuk dengan akun Google terlebih dahulu.');
      }
      const uploaded = await uploadFileToGoogleDrive(token, file);
      await apiRequest(`/api/cycles/${cycleId}/documents/link-drive`, {
        method: 'POST',
        body: JSON.stringify({
          category: driveCat,
          title: driveTitle.trim() || uploaded.name,
          fileName: uploaded.name,
          driveUrl: uploaded.webViewLink,
          driveFileId: uploaded.id,
        }),
      });
      pushToast({
        type: 'success',
        title: 'File diunggah ke Google Drive & ditautkan',
        message: uploaded.name,
      });
      setDriveTitle('');
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal unggah ke Google Drive',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (docId: string, versionId?: string) => {
    try {
      const res = await apiRequest<{ downloadUrl: string }>(`/api/documents/${docId}/download-token`, {
        method: 'POST',
        body: JSON.stringify({ versionId }),
      });
      const a = document.createElement('a');
      a.href = res.data.downloadUrl;
      a.download = '';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      pushToast({ type: 'error', title: 'Unduhan ditolak', message: err instanceof Error ? err.message : '' });
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/cycles/${cycleId}/discussions`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText }),
      });
      setCommentText('');
      await loadDetail();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengirim komentar', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <SkeletonTable rows={6} />;
  if (error || !data) {
    return <ErrorState message={error?.message || 'Data tidak ditemukan.'} code={error?.code} onRetry={loadDetail} />;
  }

  const { cycle, equipment, multiYearCycles, allowedTransitions, completeness } = data;
  const isClient = user?.role === 'KLIEN';

  const tabs: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'ringkasan', label: 'Ringkasan', icon: Info },
    { key: 'dokumen', label: `Dokumen (${data.documents.length})`, icon: FileText },
    { key: 'milestone', label: `Milestone 7–10 (${data.milestones.length})`, icon: Flag },
    { key: 'jadwal', label: 'Jadwal', icon: Calendar },
    { key: 'temuan', label: `Temuan (${data.findings.length})`, icon: AlertTriangle },
    { key: 'alerts', label: `Alert (${data.alerts.length})`, icon: ShieldAlert },
    { key: 'deliverable', label: 'Checklist', icon: CheckSquare },
    { key: 'riwayat', label: 'Riwayat', icon: History },
    { key: 'diskusi', label: `Diskusi (${data.discussions.length})`, icon: MessageSquare },
  ];

  const selectedOpt = allowedTransitions.find((o) => o.targetStage === transTarget);

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={() => onNavigate('/pipeline')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#176B87] hover:underline"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Kembali ke Pipeline</span>
      </button>

      {/* Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-semibold text-slate-900 font-mono">{cycle.equipmentCode}</h1>
              <span className="text-sm font-medium text-slate-700">{cycle.equipmentName}</span>
              {cycle.grade && (
                <StatusBadge
                  tone={cycle.grade === 'A' ? 'success' : cycle.grade === 'B' ? 'info' : 'danger'}
                  label={`Grade ${cycle.grade}`}
                  compact
                />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>Tahun {cycle.contractYear}</span>
              <span>·</span>
              <span>{cycle.equipmentTypeName}</span>
              <span>·</span>
              <span>Bidang {cycle.bidang}</span>
              <span>·</span>
              <span>Area {cycle.area}</span>
              <span>·</span>
              <span>QR: {cycle.qrToken}</span>
              <span>·</span>
              <span>PIC: {cycle.ownerName}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <StageStatusBadge stage={cycle.currentStage} />
            <AgingStatusBadge status={cycle.agingStatus} days={cycle.agingDays} />
            <span className="font-mono text-sm font-semibold text-[#123B63] tabular-nums">
              {formatPercent(cycle.progressPct, 0)}
            </span>
          </div>
        </div>

        <div className="mt-5 pt-3 border-t border-slate-200 flex gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  active ? 'bg-[#123B63] text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB: RINGKASAN */}
      {activeTab === 'ringkasan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Identitas Fisik Equipment vs Inspection Cycle
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">Kode Master Alat</p>
                  <p className="font-mono font-semibold text-slate-900">{equipment?.code}</p>
                </div>
                <div>
                  <p className="text-slate-500">Spesifikasi</p>
                  <p className="text-slate-900">{equipment?.spec}</p>
                </div>
                <div>
                  <p className="text-slate-500">Masuk Tahap Sejak</p>
                  <p className="font-mono text-slate-900">{formatWibDateTime(cycle.stageEnteredAt)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Kebutuhan Shutdown</p>
                  <p className="text-slate-900">{cycle.requiresShutdown ? 'Ya (Wajib Window)' : 'Tidak'}</p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-900 mb-2">Timeline Lintas Tahun Kontrak (2024–2026)</p>
                <div className="space-y-2">
                  {multiYearCycles.map((mc) => (
                    <button
                      key={mc.id}
                      type="button"
                      onClick={() => onNavigate(`/cycles/${mc.id}`)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${
                        mc.id === cycle.id ? 'border-[#2F80C0] bg-[#2F80C0]/5' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="font-mono font-semibold text-[#123B63]">
                        Tahun {mc.contractYear} {mc.isBackfilled ? '(Backfill)' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {mc.grade && <span className="font-mono text-slate-700">Grade {mc.grade}</span>}
                        <StageStatusBadge stage={mc.currentStage} compact />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Allowed Transition Card */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">Aksi Perpindahan Tahap (Stage Gate)</h2>
            {isClient ? (
              <p className="text-xs text-slate-500 mt-2">Akun KLIEN bersifat read-only dan tidak dapat mengubah tahap.</p>
            ) : allowedTransitions.length === 0 ? (
              <p className="text-xs text-slate-500 mt-2">
                Tidak ada transisi tahap yang tersedia untuk peran Anda pada tahap ini.
              </p>
            ) : (
              <form onSubmit={handleTransition} className="mt-3 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tahap Tujuan</label>
                  <select
                    value={transTarget}
                    onChange={(e) => setTransTarget(e.target.value as PipelineStage)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    {allowedTransitions.map((o) => (
                      <option key={o.targetStage} value={o.targetStage}>
                        {o.label} {!o.gatePassed ? '(Gate belum terpenuhi)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedOpt && !selectedOpt.gatePassed && (
                  <div className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/5 p-2.5 text-[#911B12]">
                    <p className="font-semibold">Syarat belum terpenuhi:</p>
                    <ul className="list-disc pl-4 mt-1 space-y-0.5">
                      {selectedOpt.gateReasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedOpt?.requiresMilestoneFields && (
                  <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                    <p className="font-semibold text-slate-800">
                      Input Milestone {getMilestoneLabel(selectedOpt.requiresMilestoneFields)} (Tanpa Scan)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-600 mb-0.5">Tanggal</label>
                        <input
                          type="date"
                          required
                          value={transMsDate}
                          onChange={(e) => setTransMsDate(e.target.value)}
                          className="w-full h-8 px-2 rounded border border-slate-300 bg-white"
                        />
                      </div>
                      {selectedOpt.requiresMilestoneFields === 'SUKET_ISSUED' && (
                        <>
                          <div>
                            <label className="block text-slate-600 mb-0.5">Nomor SUKET</label>
                            <input
                              type="text"
                              required
                              value={transMsNumber}
                              onChange={(e) => setTransMsNumber(e.target.value)}
                              className="w-full h-8 px-2 rounded border border-slate-300 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-0.5">Masa Berlaku</label>
                            <input
                              type="date"
                              value={transMsExpiry}
                              onChange={(e) => setTransMsExpiry(e.target.value)}
                              className="w-full h-8 px-2 rounded border border-slate-300 bg-white"
                            />
                          </div>
                        </>
                      )}
                      {selectedOpt.requiresMilestoneFields === 'HANDED_OVER' && (
                        <div>
                          <label className="block text-slate-600 mb-0.5">Penerima (Unit SHE)</label>
                          <input
                            type="text"
                            required
                            value={transMsRecipient}
                            onChange={(e) => setTransMsRecipient(e.target.value)}
                            className="w-full h-8 px-2 rounded border border-slate-300 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {selectedOpt?.requiresReasonCode && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Kode Alasan (Wajib R01–R14)</label>
                    <select
                      value={transReasonCode}
                      onChange={(e) => setTransReasonCode(e.target.value as ReasonCode)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                    >
                      {REASON_CODES.map((rc) => (
                        <option key={rc.code} value={rc.code}>
                          {rc.code} — {rc.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Catatan {selectedOpt?.requiresRemark ? '(Wajib)' : '(Opsional)'}
                  </label>
                  <textarea
                    rows={2}
                    required={selectedOpt?.requiresRemark}
                    value={transRemark}
                    onChange={(e) => setTransRemark(e.target.value)}
                    className="w-full p-2 rounded-lg border border-slate-300"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || (!selectedOpt?.gatePassed && !selectedOpt?.requiresMilestoneFields)}
                  className="w-full h-9 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-50 text-white font-medium"
                >
                  {submitting ? 'Memproses...' : 'Pindahkan Tahap'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB: DOKUMEN */}
      {activeTab === 'dokumen' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2">
              {completeness.photos.every((p) => p.complete) ? (
                <CheckCircle2 className="w-4 h-4 text-[#2E7D5B]" />
              ) : (
                <XCircle className="w-4 h-4 text-[#B42318]" />
              )}
              <span>Foto Wajib Lengkap</span>
            </div>
            <div className="flex items-center gap-2">
              {completeness.hasDraft ? (
                <CheckCircle2 className="w-4 h-4 text-[#2E7D5B]" />
              ) : (
                <XCircle className="w-4 h-4 text-slate-400" />
              )}
              <span>Draft Laporan</span>
            </div>
            <div className="flex items-center gap-2">
              {completeness.hasFinalEditable ? (
                <CheckCircle2 className="w-4 h-4 text-[#2E7D5B]" />
              ) : (
                <XCircle className="w-4 h-4 text-slate-400" />
              )}
              <span>Final Word/Excel</span>
            </div>
            <div className="flex items-center gap-2">
              {completeness.hasFinalPdf ? (
                <CheckCircle2 className="w-4 h-4 text-[#2E7D5B]" />
              ) : (
                <XCircle className="w-4 h-4 text-slate-400" />
              )}
              <span>Final PDF</span>
            </div>
          </div>

          {!isClient && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-[#176B87]" />
                  <span>Tautkan Lampiran (Link Google Drive)</span>
                </p>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-medium text-slate-700">
                  <Upload className="w-3.5 h-3.5 text-[#176B87]" />
                  <span>Upload File ke Google Drive</span>
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setPendingDriveFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <form onSubmit={handleLinkDriveUrl} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <div className="md:col-span-3">
                  <select
                    value={driveCat}
                    onChange={(e) => setDriveCat(e.target.value as DocumentCategory)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {(Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <input
                    type="text"
                    value={driveTitle}
                    onChange={(e) => setDriveTitle(e.target.value)}
                    placeholder="Judul lampiran (opsional)"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <div className="md:col-span-4">
                  <input
                    type="url"
                    required
                    value={driveUrlInput}
                    onChange={(e) => setDriveUrlInput(e.target.value)}
                    placeholder="https://drive.google.com/file/d/..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={submitting || !driveUrlInput.trim()}
                    className="w-full h-9 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-50 text-white font-medium"
                  >
                    Simpan Link
                  </button>
                </div>
              </form>
            </div>
          )}

          {data.documents.length === 0 ? (
            <p className="text-slate-500">Belum ada dokumen atau link Google Drive tersedia untuk cycle ini.</p>
          ) : (
            <div className="space-y-2.5">
              {data.documents.map((doc) => (
                <div key={doc.id} className="p-3.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-[#123B63]">{doc.namaBaku || doc.namaAsli}</p>
                    <p className="text-[11px] text-slate-500">
                      {DOCUMENT_CATEGORY_LABELS[doc.category]} · v{doc.currentVersion} · Pengunggah: {doc.uploadedByName}
                      {doc.reportNumber ? ` · No: ${doc.reportNumber}` : ''}
                    </p>
                    {doc.driveUrl && (
                      <p className="text-[11px] font-mono text-[#176B87] truncate max-w-xl mt-0.5">{doc.driveUrl}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <DocStatusBadge status={doc.status} />
                    {doc.driveUrl ? (
                      <a
                        href={doc.driveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Buka Google Drive</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDownload(doc.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50"
                      >
                        <Download className="w-3 h-3" />
                        <span>Unduh</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <Modal
            open={Boolean(pendingDriveFile)}
            onClose={() => setPendingDriveFile(null)}
            title="Konfirmasi Upload ke Google Drive"
            subtitle="Berkas akan diunggah ke akun Google Drive Anda dan tautannya disimpan ke unit ini."
          >
            <div className="space-y-4 text-xs text-slate-700">
              <p>
                Apakah Anda yakin ingin mengunggah berkas <strong>{pendingDriveFile?.name}</strong> ke Google Drive
                Anda dan menautkannya pada unit <strong>{cycle.equipmentCode}</strong> ({driveCat})?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDriveFile(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUploadToDrive}
                  className="px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white font-medium"
                >
                  Ya, Unggah ke Google Drive
                </button>
              </div>
            </div>
          </Modal>
        </div>
      )}

      {/* TAB: MILESTONE TAHAP 7-10 (NO SCAN UPLOAD) */}
      {activeTab === 'milestone' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Milestone Tahap 7–10 (Pencatatan Ringan Tanpa Upload Scan)
            </h2>
            {data.milestones.length === 0 ? (
              <p className="text-slate-500">Belum ada milestone tahap 7–10 tercatat.</p>
            ) : (
              <div className="space-y-2.5">
                {data.milestones.map((m) => (
                  <div key={m.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#123B63]">{getMilestoneLabel(m.type)}</span>
                      <span className="font-mono text-slate-600">{formatWibDate(m.date)}</span>
                    </div>
                    <p className="text-slate-700">
                      Nomor: <span className="font-mono font-medium">{m.number || '—'}</span>
                      {m.recipient ? ` · Penerima: ${m.recipient}` : ''}
                      {m.expiryDate ? ` · Berlaku s.d. ${formatWibDate(m.expiryDate)}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      PIC: {m.picName} {m.notes ? `· ${m.notes}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="font-display text-sm font-semibold text-slate-900 mb-3">Catat / Perbarui Milestone</h3>
            {(user?.role === 'DOC_CONTROLLER' || user?.role === 'PM' || user?.role === 'ADMIN') ? (
              <form onSubmit={handleSaveMilestone} className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jenis Milestone</label>
                  <select
                    value={msType}
                    onChange={(e) => setMsType(e.target.value as MilestoneType)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="SUBMITTED_TO_AUTHORITY">7. Pengajuan ke Instansi (Disnaker)</option>
                    <option value="SUKET_ISSUED">8. Penerbitan SUKET</option>
                    <option value="PRINTED_BOUND">9. Cetak & Jilid Laporan</option>
                    <option value="HANDED_OVER">10. Serah Terima ke Unit SHE</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={msDate}
                    onChange={(e) => setMsDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Nomor Surat / Nomor SUKET / Resi</label>
                  <input
                    type="text"
                    required={msType === 'SUKET_ISSUED'}
                    value={msNumber}
                    onChange={(e) => setMsNumber(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                {msType === 'SUKET_ISSUED' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Masa Berlaku SUKET</label>
                    <input
                      type="date"
                      value={msExpiry}
                      onChange={(e) => setMsExpiry(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                )}
                {msType === 'HANDED_OVER' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Penerima Unit SHE</label>
                    <input
                      type="text"
                      required
                      value={msRecipient}
                      onChange={(e) => setMsRecipient(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Catatan</label>
                  <input
                    type="text"
                    value={msNotes}
                    onChange={(e) => setMsNotes(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300"
                  />
                </div>
                <button type="submit" disabled={submitting} className="w-full h-9 rounded-lg bg-[#123B63] text-white font-medium">
                  Simpan Milestone
                </button>
              </form>
            ) : (
              <p className="text-slate-500">Hanya Document Controller, PM, atau ADMIN yang mencatat milestone tahap 7–10.</p>
            )}
          </div>
        </div>
      )}

      {/* TAB: JADWAL */}
      {activeTab === 'jadwal' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">Jadwal & Riwayat Reschedule</h2>
            {!isClient && (
              <button
                type="button"
                onClick={() => onNavigate('/scheduling')}
                className="px-3 py-1.5 rounded-lg bg-[#123B63] text-white font-medium"
              >
                Kelola di Scheduling
              </button>
            )}
          </div>
          {data.schedules.length === 0 ? (
            <p className="text-slate-500">Belum ada jadwal untuk cycle ini.</p>
          ) : (
            <div className="space-y-2.5">
              {data.schedules.map((s) => (
                <div key={s.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      {formatWibTimeRange(s.plannedStart, s.plannedEnd)}
                    </span>
                    <StatusBadge tone="info" label={s.status} compact />
                  </div>
                  <p className="text-slate-700">
                    Inspektor: {s.inspectorName} · Disnaker: {s.disnakerAttendance}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: TEMUAN */}
      {activeTab === 'temuan' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <h2 className="font-display text-sm font-semibold text-slate-900">Temuan Teknis & Tindak Lanjut</h2>
          {data.findings.length === 0 ? (
            <p className="text-slate-500">Tidak ada temuan tercatat pada cycle ini.</p>
          ) : (
            <div className="space-y-2.5">
              {data.findings.map((f) => (
                <div key={f.id} className="p-3.5 rounded-lg border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        tone={f.severity === 'CRITICAL' || f.severity === 'HIGH' ? 'danger' : 'warning'}
                        label={`${f.severity} · ${f.status}`}
                        compact
                      />
                      <span className="text-slate-500">{f.category}</span>
                    </div>
                    <span className="font-mono text-slate-500">Due: {formatWibDate(f.dueDate)}</span>
                  </div>
                  <p className="font-medium text-slate-900">{f.description}</p>
                  <p className="text-slate-600">Rekomendasi: {f.recommendation}</p>
                </div>
              ))}
            </div>
          )}

          {(user?.role === 'INSPEKTOR' || user?.role === 'PM' || user?.role === 'QAQC' || user?.role === 'ADMIN') && (
            <form onSubmit={handleAddFinding} className="pt-4 border-t border-slate-200 space-y-3 max-w-xl">
              <h3 className="font-semibold text-slate-900">Tambah Temuan Baru</h3>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={findingCategory}
                  onChange={(e) => setFindingCategory(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  {FINDING_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={findingSev}
                  onChange={(e) => setFindingSev(e.target.value as FindingSeverity)}
                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
                <input
                  type="date"
                  value={findingDue}
                  onChange={(e) => setFindingDue(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-300"
                />
              </div>
              <input
                type="text"
                required
                value={findingDesc}
                onChange={(e) => setFindingDesc(e.target.value)}
                placeholder="Deskripsi temuan..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
              <input
                type="text"
                required
                value={findingRec}
                onChange={(e) => setFindingRec(e.target.value)}
                placeholder="Rekomendasi perbaikan..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
              <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
                Simpan Temuan
              </button>
            </form>
          )}
        </div>
      )}

      {/* TAB: ALERTS */}
      {activeTab === 'alerts' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">Alert Diagnostik Terkait Cycle Ini</h2>
            <button type="button" onClick={() => onNavigate('/diagnostics')} className="text-[#176B87] hover:underline font-medium">
              Kelola di Diagnostic Dashboard
            </button>
          </div>
          {data.alerts.length === 0 ? (
            <p className="text-slate-500">Tidak ada alert diagnostik aktif pada cycle ini.</p>
          ) : (
            <div className="space-y-2">
              {data.alerts.map((a) => (
                <div key={a.id} className="p-3 rounded-lg border border-slate-200 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">
                      <span className="font-mono text-[#123B63]">{a.ruleId}</span> · {a.ruleName}
                    </p>
                    <p className="text-slate-600 mt-0.5">{a.evidence}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Saran: {a.suggestedAction}</p>
                  </div>
                  <StatusBadge
                    tone={a.status === 'RESOLVED' ? 'success' : a.severity === 'HIGH' ? 'danger' : 'warning'}
                    label={a.status}
                    compact
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: CHECKLIST */}
      {activeTab === 'deliverable' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5 text-xs">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-3">Checklist Prasyarat Tahap</h2>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {data.checklists.map((c) => (
                <div key={c.id} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{c.label}</p>
                    <p className="text-[11px] text-slate-500">Syarat: {STAGE_METADATA[c.stageRequirement].label}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={c.status === 'DONE' ? 'success' : 'warning'} label={c.status} compact />
                    {!isClient && (
                      <button
                        type="button"
                        onClick={() => handleToggleChecklist('checklist', c.id, c.status === 'DONE' ? 'PENDING' : 'DONE')}
                        className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                      >
                        {c.status === 'DONE' ? 'Batalkan' : 'Tandai Selesai'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-3">Deliverable Kontrak</h2>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {data.deliverables.map((d) => (
                <div key={d.id} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-slate-900">{d.label}</p>
                    <p className="text-[11px] text-slate-500">Ref: {d.contractRef}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={d.status === 'DONE' ? 'success' : 'warning'} label={d.status} compact />
                    {!isClient && (
                      <button
                        type="button"
                        onClick={() => handleToggleChecklist('deliverable', d.id, d.status === 'DONE' ? 'PENDING' : 'DONE')}
                        className="px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                      >
                        {d.status === 'DONE' ? 'Batalkan' : 'Tandai Selesai'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: RIWAYAT */}
      {activeTab === 'riwayat' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs">
          <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">Riwayat Tahap (Append-Only)</h2>
          <div className="space-y-3">
            {data.stageHistory.map((sh) => (
              <div key={sh.id} className="flex items-start gap-3">
                <span className="mt-1.5 w-2 h-2 rounded-full bg-[#2F80C0] shrink-0" />
                <div>
                  <p className="font-medium text-slate-900">
                    <span className="font-mono text-slate-500 mr-2">{formatWibDateTime(sh.changedAt)}</span>
                    {sh.fromStage ? STAGE_METADATA[sh.fromStage].label : 'Awal'} → {STAGE_METADATA[sh.toStage].label}
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Oleh {sh.changedByName} {sh.reasonCode ? `[${sh.reasonCode}]` : ''} · {sh.remark}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: DISKUSI */}
      {activeTab === 'diskusi' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
          <h2 className="font-display text-sm font-semibold text-slate-900">Diskusi Internal Cycle</h2>
          <div className="space-y-2.5">
            {data.discussions.length === 0 ? (
              <p className="text-slate-500">Belum ada komentar diskusi.</p>
            ) : (
              data.discussions.map((d) => (
                <div key={d.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {d.authorName} ({d.authorRole})
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">{formatWibDateTime(d.createdAt)}</span>
                  </div>
                  <p className="text-slate-700 mt-1">{d.content}</p>
                </div>
              ))
            )}
          </div>
          {!isClient && (
            <form onSubmit={handlePostComment} className="flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Tulis catatan koordinasi..."
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300"
              />
              <button type="submit" disabled={submitting || !commentText.trim()} className="px-4 h-9 rounded-lg bg-[#123B63] text-white font-medium">
                Kirim
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
