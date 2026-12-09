import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FilePlus2,
  FolderInput,
  Image as ImageIcon,
  Inbox,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Search,
  Send,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  BulkIngestResultItem,
  DOCUMENT_CATEGORY_LABELS,
  DocumentCategory,
  DocumentRecord,
  InspectionCycle,
  PHOTO_CATEGORY_LABELS,
  PhotoCategory,
} from '../../shared/types';
import { apiRequest, ApiClientError } from '../lib/api';
import { formatBytes, formatWibDateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { KpiCard } from '../components/ui/KpiCard';
import { DocStatusBadge, StatusBadge } from '../components/ui/StatusBadge';
import { EmptyState, SkeletonTable } from '../components/ui/States';
import { Drawer, Modal } from '../components/ui/Overlay';
import { getGoogleAccessToken, googleSignIn } from '../lib/googleWorkspaceAuth';
import { uploadFileToGoogleDrive } from '../lib/googleSheetsClient';

interface DocsPayload {
  documents: DocumentRecord[];
  kpi: {
    totalRegistered: number;
    pendingReview: number;
    revisionRequested: number;
    approvedOrFinal: number;
    inboxCount: number;
    missingChecklists: number;
  };
}

export function DocumentManagementPage({
  filters,
  onNavigate,
}: {
  filters: GlobalFilters;
  onNavigate: (path: string) => void;
}) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [data, setData] = useState<DocsPayload | null>(null);
  const [cycles, setCycles] = useState<InspectionCycle[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'all' | 'inbox' | 'review'>(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'inbox' || t === 'review' ? t : 'all';
  });
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [catFilter, setCatFilter] = useState('');
  const [search, setSearch] = useState('');

  // Drawer
  const [activeDoc, setActiveDoc] = useState<DocumentRecord | null>(null);
  const [reviewRemark, setReviewRemark] = useState('');
  const [correctModalOpen, setCorrectModalOpen] = useState(false);
  const [correctReason, setCorrectReason] = useState('');
  const [correctFile, setCorrectFile] = useState<File | null>(null);

  // Single upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upCycleId, setUpCycleId] = useState('');
  const [upCat, setUpCat] = useState<DocumentCategory>('LAP-DRAFT');
  const [upPhotoCat, setUpPhotoCat] = useState<PhotoCategory>('AREA');
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upNotes, setUpNotes] = useState('');
  const [upDocId, setUpDocId] = useState<string | undefined>(undefined);

  // Bulk upload modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  const [bulkReport, setBulkReport] = useState<BulkIngestResultItem[] | null>(null);

  // Map Inbox modal
  const [mapDoc, setMapDoc] = useState<DocumentRecord | null>(null);
  const [mapCycleId, setMapCycleId] = useState('');
  const [mapCat, setMapCat] = useState<DocumentCategory>('LAP-DRAFT');
  const [mapPhotoCat, setMapPhotoCat] = useState<PhotoCategory>('UMUM');

  // Google Drive Link modal
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveDocId, setDriveDocId] = useState<string | undefined>(undefined);
  const [driveCycleId, setDriveCycleId] = useState('');
  const [driveCat, setDriveCat] = useState<DocumentCategory>('LAP-DRAFT');
  const [drivePhotoCat, setDrivePhotoCat] = useState<PhotoCategory>('AREA');
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveNotes, setDriveNotes] = useState('');
  const [pendingDriveFile, setPendingDriveFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ year: String(filters.year), pageSize: '120' });
      if (catFilter) qs.set('category', catFilter);
      if (search.trim()) qs.set('search', search.trim());
      if (activeTab === 'inbox') qs.set('inboxOnly', 'true');
      if (activeTab === 'review') qs.set('status', 'IN_REVIEW');
      const res = await apiRequest<DocsPayload>(`/api/documents?${qs.toString()}`);
      setData(res.data);
      if (activeDoc) {
        const updated = res.data.documents.find((d) => d.id === activeDoc.id);
        if (updated) setActiveDoc(updated);
      }
    } finally {
      setLoading(false);
    }
  }, [filters.year, catFilter, search, activeTab, activeDoc?.id]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  useEffect(() => {
    if (user?.role === 'KLIEN') return;
    apiRequest<InspectionCycle[]>(`/api/cycles?year=${filters.year}&pageSize=350`)
      .then((res) => {
        setCycles(res.data);
        if (res.data.length > 0 && !mapCycleId) {
          setMapCycleId(res.data[0].id);
        }
      })
      .catch(() => {});
  }, [filters.year, user?.role, mapCycleId]);

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleSingleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upFile) return;
    setSubmitting(true);
    try {
      const contentBase64 = await fileToBase64(upFile);
      const res = await apiRequest<{ status: string; document: DocumentRecord }>('/api/documents/ingest', {
        method: 'POST',
        body: JSON.stringify({
          cycleId: upCycleId || null,
          documentId: upDocId,
          category: upCat,
          photoCategory: upCat === 'FOTO' ? upPhotoCat : undefined,
          fileName: upFile.name,
          mimeType: upFile.type || 'application/pdf',
          contentBase64,
          notes: upNotes,
          year: filters.year,
        }),
      });
      pushToast({
        type: res.data.status === 'INBOX' ? 'warning' : 'success',
        title:
          res.data.status === 'INBOX'
            ? 'Berkas masuk ke Inbox Dokumen (_inbox)'
            : `Tersimpan: ${res.data.document.namaBaku}`,
      });
      setUploadOpen(false);
      setUpFile(null);
      setUpNotes('');
      setUpDocId(undefined);
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengunggah berkas', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkFiles.length) return;
    setSubmitting(true);
    try {
      const payloadFiles = await Promise.all(
        bulkFiles.map(async (f) => ({
          fileName: f.name,
          mimeType: f.type || 'application/octet-stream',
          contentBase64: await fileToBase64(f),
          year: filters.year,
        }))
      );
      const res = await apiRequest<{ results: BulkIngestResultItem[] }>('/api/documents/bulk-ingest', {
        method: 'POST',
        body: JSON.stringify({ files: payloadFiles }),
      });
      setBulkReport(res.data.results);
      pushToast({ type: 'success', title: `Bulk ingest ${bulkFiles.length} berkas selesai` });
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Bulk upload gagal', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMapInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapDoc || !mapCycleId) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/documents/${mapDoc.id}/map`, {
        method: 'POST',
        body: JSON.stringify({
          cycleId: mapCycleId,
          category: mapCat,
          photoCategory: mapCat === 'FOTO' ? mapPhotoCat : undefined,
        }),
      });
      pushToast({ type: 'success', title: 'Berkas Inbox berhasil dipetakan ke cycle' });
      setMapDoc(null);
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memetakan berkas', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReview = async (docId: string) => {
    setSubmitting(true);
    try {
      await apiRequest(`/api/documents/${docId}/submit-review`, { method: 'POST' });
      pushToast({ type: 'success', title: 'Diajukan ke antrean review QA/QC' });
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengajukan review', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewDecision = async (docId: string, decision: 'approve' | 'reject') => {
    setSubmitting(true);
    try {
      await apiRequest(`/api/documents/${docId}/${decision}`, {
        method: 'POST',
        body: JSON.stringify({ remark: reviewRemark }),
      });
      pushToast({
        type: decision === 'approve' ? 'success' : 'warning',
        title:
          decision === 'approve'
            ? 'Dokumen disetujui QA/QC (APPROVED)'
            : 'Revisi diminta · Cycle otomatis kembali ke Draft Laporan',
      });
      setReviewRemark('');
      await loadDocs();
    } catch (err) {
      const apiErr = err instanceof ApiClientError ? err : null;
      pushToast({ type: 'error', title: apiErr?.message || 'Review gagal' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinalize = async (docId: string) => {
    setSubmitting(true);
    try {
      await apiRequest(`/api/documents/${docId}/finalize`, { method: 'POST' });
      pushToast({ type: 'success', title: 'Dokumen dikunci FINAL (Immutable)' });
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal finalisasi', message: err instanceof Error ? err.message : '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCorrectFinal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc || !correctFile) return;
    setSubmitting(true);
    try {
      const contentBase64 = await fileToBase64(correctFile);
      await apiRequest(`/api/documents/${activeDoc.id}/correct`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: correctFile.name,
          mimeType: correctFile.type || 'application/pdf',
          contentBase64,
          reason: correctReason,
        }),
      });
      pushToast({ type: 'success', title: 'Koreksi resmi PM tersimpan (versi lama SUPERSEDED)' });
      setCorrectModalOpen(false);
      setCorrectReason('');
      setCorrectFile(null);
      await loadDocs();
    } catch (err) {
      pushToast({ type: 'error', title: 'Koreksi resmi gagal', message: err instanceof Error ? err.message : '' });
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

  const handleLinkDriveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveUrlInput.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ status: string; document: DocumentRecord }>('/api/documents/link-drive', {
        method: 'POST',
        body: JSON.stringify({
          cycleId: driveCycleId || null,
          documentId: driveDocId,
          category: driveCat,
          photoCategory: driveCat === 'FOTO' ? drivePhotoCat : undefined,
          title: driveTitle.trim() || undefined,
          driveUrl: driveUrlInput.trim(),
          notes: driveNotes.trim() || undefined,
          year: filters.year,
        }),
      });
      pushToast({
        type: res.data.status === 'INBOX' ? 'warning' : 'success',
        title:
          res.data.status === 'INBOX'
            ? 'Link Google Drive masuk ke Inbox Dokumen (_inbox)'
            : `Link Google Drive ditautkan: ${res.data.document.namaBaku || res.data.document.namaAsli}`,
      });
      setDriveModalOpen(false);
      setDriveDocId(undefined);
      setDriveTitle('');
      setDriveUrlInput('');
      setDriveNotes('');
      await loadDocs();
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
      const res = await apiRequest<{ status: string; document: DocumentRecord }>('/api/documents/link-drive', {
        method: 'POST',
        body: JSON.stringify({
          cycleId: driveCycleId || null,
          documentId: driveDocId,
          category: driveCat,
          photoCategory: driveCat === 'FOTO' ? drivePhotoCat : undefined,
          title: driveTitle.trim() || uploaded.name,
          fileName: uploaded.name,
          driveUrl: uploaded.webViewLink,
          driveFileId: uploaded.id,
          notes: driveNotes.trim() || undefined,
          year: filters.year,
        }),
      });
      pushToast({
        type: res.data.status === 'INBOX' ? 'warning' : 'success',
        title: 'File diunggah ke Google Drive & ditautkan',
        message: uploaded.name,
      });
      setDriveModalOpen(false);
      setDriveDocId(undefined);
      setDriveTitle('');
      setDriveUrlInput('');
      setDriveNotes('');
      await loadDocs();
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

  const isClient = user?.role === 'KLIEN';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Document Management & Inbox</h1>
          <p className="text-xs text-slate-600 mt-1">
            Hanya mengelola dokumen inti Riksa Uji (Foto, Draft, Laporan Final Word/Excel/PDF, Data Ukur, Template).
            Scan SUKET & surat pendukung berada di luar ruang lingkup sistem.
          </p>
        </div>

        {!isClient && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDriveDocId(undefined);
                setDriveCycleId('');
                setDriveTitle('');
                setDriveUrlInput('');
                setDriveNotes('');
                setDriveModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 text-xs font-medium"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tautkan Link Google Drive</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkFiles([]);
                setBulkReport(null);
                setBulkOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <FolderInput className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bulk Upload</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setUpDocId(undefined);
                setUpCycleId('');
                setUpFile(null);
                setUploadOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Dokumen</span>
            </button>
          </div>
        )}
      </div>

      {isClient && (
        <div className="rounded-xl border border-[#2F80C0]/30 bg-[#2F80C0]/5 p-3.5 text-xs text-[#123B63]">
          Portal Klien (Unit SHE PT Semen Padang): hanya menampilkan dokumen berstatus <strong>FINAL</strong> untuk
          peralatan yang sudah berstatus <strong>Diserahkan ke SHE</strong>.
        </div>
      )}

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <KpiCard label="Dokumen Terdaftar" value={data.kpi.totalRegistered} subtext={`Tahun ${filters.year}`} />
          <KpiCard
            label="Menunggu Review QA/QC"
            value={data.kpi.pendingReview}
            tone={data.kpi.pendingReview > 0 ? 'warning' : 'success'}
          />
          <KpiCard
            label="Perlu Revisi"
            value={data.kpi.revisionRequested}
            tone={data.kpi.revisionRequested > 0 ? 'danger' : 'success'}
          />
          <KpiCard label="Approved / Final" value={data.kpi.approvedOrFinal} tone="success" />
          {!isClient && user?.role !== 'INSPEKTOR' && (
            <KpiCard
              label="Inbox Dokumen (_inbox)"
              value={data.kpi.inboxCount}
              tone={data.kpi.inboxCount > 0 ? 'warning' : 'success'}
              onClick={() => setActiveTab('inbox')}
              actionLabel="Buka Inbox"
            />
          )}
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 p-1 rounded-lg bg-slate-100 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-md font-medium ${activeTab === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Semua Dokumen
          </button>
          {!isClient && user?.role !== 'INSPEKTOR' && (
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`px-3 py-1.5 rounded-md font-medium inline-flex items-center gap-1.5 ${
                activeTab === 'inbox' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>Inbox ({data?.kpi.inboxCount || 0})</span>
            </button>
          )}
          {!isClient && (
            <button
              type="button"
              onClick={() => setActiveTab('review')}
              className={`px-3 py-1.5 rounded-md font-medium ${
                activeTab === 'review' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Antrean Review ({data?.kpi.pendingReview || 0})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
          >
            <option value="">Semua Kategori Inti</option>
            {(Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[]).map((k) => (
              <option key={k} value={k}>
                {DOCUMENT_CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>

          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode alat atau nama baku..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300"
            />
          </div>

          <div className="flex border border-slate-300 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-2 ${viewMode === 'table' ? 'bg-slate-100 text-[#123B63]' : 'text-slate-500'}`}
              title="Tampilan Tabel"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-2 ${viewMode === 'grid' ? 'bg-slate-100 text-[#123B63]' : 'text-slate-500'}`}
              title="Tampilan Galeri / Kartu"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {loading || !data ? (
        <SkeletonTable rows={6} />
      ) : data.documents.length === 0 ? (
        <EmptyState title="Tidak ada dokumen" description="Tidak ada berkas yang cocok dengan filter saat ini." />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.documents.map((doc) => (
            <div
              key={doc.id}
              onClick={() => setActiveDoc(doc)}
              className="rounded-xl border border-slate-200 bg-white p-4 hover:border-[#2F80C0] cursor-pointer space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-[#123B63] shrink-0">
                  {doc.category === 'FOTO' ? <ImageIcon className="w-4 h-4" /> : <FilePlus2 className="w-4 h-4" />}
                </div>
                <DocStatusBadge status={doc.status} />
              </div>
              <div>
                <p className="font-mono font-semibold text-[#123B63] truncate">
                  {doc.namaBaku || doc.namaAsli}
                </p>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">Asli: {doc.namaAsli}</p>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>{doc.equipmentCode || 'Inbox (_inbox)'}</span>
                <div className="flex items-center gap-2">
                  {doc.driveUrl && (
                    <a
                      href={doc.driveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 text-[#176B87] hover:underline font-medium"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Drive</span>
                    </a>
                  )}
                  <span>v{doc.currentVersion}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Nama Baku & Nama Asli</th>
                <th className="px-4 py-2.5 text-left font-semibold">Alat & Kategori</th>
                <th className="px-4 py-2.5 text-left font-semibold">Versi</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 cursor-pointer" onClick={() => setActiveDoc(doc)}>
                    <p className="font-mono font-semibold text-[#123B63]">{doc.namaBaku || '(Belum diberi nama baku)'}</p>
                    <p className="text-[11px] text-slate-500">Asli: {doc.namaAsli}</p>
                    {doc.driveUrl ? (
                      <p className="text-[10px] font-mono text-[#176B87] truncate max-w-sm">{doc.driveUrl}</p>
                    ) : (
                      <p className="text-[10px] font-mono text-slate-400 truncate max-w-sm">{doc.logicalPath}</p>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {doc.cycleId ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(`/cycles/${doc.cycleId}`)}
                        className="font-mono font-semibold text-[#176B87] hover:underline"
                      >
                        {doc.equipmentCode}
                      </button>
                    ) : (
                      <StatusBadge tone="warning" label="Inbox (_inbox)" compact />
                    )}
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {doc.category}
                      {doc.photoCategory ? ` · ${doc.photoCategory}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-2.5 font-mono">v{String(doc.currentVersion).padStart(2, '0')}</td>
                  <td className="px-4 py-2.5">
                    <DocStatusBadge status={doc.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                    {doc.driveUrl && (
                      <a
                        href={doc.driveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Buka Google Drive</span>
                      </a>
                    )}
                    {!doc.cycleId && (user?.role === 'DOC_CONTROLLER' || user?.role === 'PM' || user?.role === 'ADMIN') && (
                      <button
                        type="button"
                        onClick={() => {
                          setMapDoc(doc);
                          setMapCat(doc.category);
                          setMapPhotoCat(doc.photoCategory || 'UMUM');
                          if (doc.candidateSuggestions?.length) {
                            setMapCycleId(doc.candidateSuggestions[0].cycleId);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[#123B63] text-white font-medium"
                      >
                        Petakan ke Cycle
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveDoc(doc)}
                      className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                    >
                      Detail
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Document Drawer */}
      <Drawer
        open={Boolean(activeDoc)}
        onClose={() => setActiveDoc(null)}
        title={activeDoc?.namaBaku || activeDoc?.namaAsli || 'Detail Dokumen'}
        subtitle={activeDoc?.logicalPath}
      >
        {activeDoc && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <DocStatusBadge status={activeDoc.status} />
              {activeDoc.driveUrl ? (
                <a
                  href={activeDoc.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Google Drive (v{activeDoc.currentVersion})</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => handleDownload(activeDoc.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Versi Aktif (v{activeDoc.currentVersion})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <p className="text-slate-500">Nama Asli</p>
                <p className="font-mono text-slate-900 break-all">{activeDoc.namaAsli}</p>
              </div>
              <div>
                <p className="text-slate-500">Kode Alat / Tahun</p>
                <p className="font-mono font-semibold text-[#123B63]">
                  {activeDoc.equipmentCode || 'Inbox (_inbox)'} · {activeDoc.contractYear}
                </p>
              </div>
              {activeDoc.reportNumber && (
                <div>
                  <p className="text-slate-500">Nomor Laporan Terkunci</p>
                  <p className="font-mono font-semibold text-[#1F5C41]">{activeDoc.reportNumber}</p>
                </div>
              )}
              {activeDoc.finalizedByName && (
                <div>
                  <p className="text-slate-500">Dikunci FINAL oleh</p>
                  <p className="text-slate-900">
                    {activeDoc.finalizedByName} ({formatWibDateTime(activeDoc.finalizedAt)})
                  </p>
                </div>
              )}
            </div>

            {/* Lifecycle Action Boxes */}
            {!isClient && activeDoc.cycleId && (
              <div className="space-y-3">
                {(activeDoc.status === 'DRAFT' || activeDoc.status === 'REVISION_REQUIRED') && user?.role !== 'QAQC' && (
                  <div className="p-3.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">Pengajuan & Pembaruan Versi</p>
                      <p className="text-[11px] text-slate-500">Unggah versi baru tidak menimpa versi sebelumnya.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDriveDocId(activeDoc.id);
                          setDriveCycleId(activeDoc.cycleId || '');
                          setDriveCat(activeDoc.category);
                          setDrivePhotoCat(activeDoc.photoCategory || 'AREA');
                          setDriveTitle(activeDoc.title || '');
                          setDriveUrlInput(activeDoc.driveUrl || '');
                          setDriveNotes('');
                          setDriveModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 font-medium"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>Tautkan Link Drive</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUpDocId(activeDoc.id);
                          setUpCycleId(activeDoc.cycleId || '');
                          setUpCat(activeDoc.category);
                          setUploadOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 font-medium"
                      >
                        Unggah Versi Baru
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitReview(activeDoc.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#123B63] text-white font-medium"
                      >
                        <Send className="w-3 h-3" />
                        <span>Ajukan Review QA/QC</span>
                      </button>
                    </div>
                  </div>
                )}

                {activeDoc.status === 'IN_REVIEW' && (user?.role === 'QAQC' || user?.role === 'PM') && (
                  <div className="p-4 rounded-lg border border-[#B7791F]/30 bg-[#B7791F]/5 space-y-3">
                    <p className="font-semibold text-slate-900">Keputusan Review QA/QC</p>
                    {user.id === activeDoc.uploadedById && (
                      <div className="p-2.5 rounded bg-[#B42318]/10 text-[#911B12] flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>Pemisahan tugas aktif: pengunggah dokumen tidak diperbolehkan menyetujui sendiri.</span>
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={reviewRemark}
                      onChange={(e) => setReviewRemark(e.target.value)}
                      placeholder="Catatan review (wajib jika meminta revisi)..."
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={submitting || !reviewRemark.trim()}
                        onClick={() => handleReviewDecision(activeDoc.id, 'reject')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#B42318] text-[#B42318] hover:bg-[#B42318]/5 font-medium disabled:opacity-40"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Minta Revisi (REVISION_REQUIRED)</span>
                      </button>
                      <button
                        type="button"
                        disabled={submitting || user.id === activeDoc.uploadedById}
                        onClick={() => handleReviewDecision(activeDoc.id, 'approve')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2E7D5B] text-white font-medium disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Setujui (APPROVED)</span>
                      </button>
                    </div>
                  </div>
                )}

                {activeDoc.status === 'APPROVED' && (user?.role === 'DOC_CONTROLLER' || user?.role === 'PM') && (
                  <div className="p-4 rounded-lg border border-[#2E7D5B]/30 bg-[#2E7D5B]/5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#1F5C41]">Siap Difinalisasi</p>
                      <p className="text-[11px] text-slate-600">
                        Mengunci status menjadi FINAL (immutable) dan mencatat hash SHA-256 final.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleFinalize(activeDoc.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] text-white font-medium shrink-0"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Kunci FINAL</span>
                    </button>
                  </div>
                )}

                {activeDoc.status === 'FINAL' && user?.role === 'PM' && (
                  <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900">Dokumen Terkunci FINAL</p>
                      <p className="text-[11px] text-slate-500">
                        Perubahan hanya dimungkinkan lewat prosedur Koreksi Resmi PM.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCorrectModalOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-[#123B63] text-[#123B63] font-medium hover:bg-[#123B63]/5"
                    >
                      Koreksi Resmi PM
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Version History */}
            <div>
              <h3 className="font-semibold text-slate-900 mb-2">Riwayat Versi (Non-Destruktif)</h3>
              <div className="space-y-2">
                {activeDoc.versions.map((v) => (
                  <div key={v.id} className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-900">
                        v{String(v.versionNumber).padStart(2, '0')} · {v.namaBaku || v.fileName}{' '}
                        {v.isCurrent && <span className="text-[#2E7D5B]">(Aktif)</span>}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {v.driveUrl ? 'Link Google Drive' : formatBytes(v.sizeBytes)} · {v.uploadedByName} · {formatWibDateTime(v.uploadedAt)}
                      </p>
                      {v.driveUrl ? (
                        <p className="text-[10px] font-mono text-[#176B87] truncate max-w-md">{v.driveUrl}</p>
                      ) : (
                        <p className="text-[10px] font-mono text-slate-400">SHA-256: {v.fileHash.slice(0, 16)}...</p>
                      )}
                      {v.revisionNote && <p className="text-[11px] text-[#8F5B12] mt-0.5">{v.revisionNote}</p>}
                    </div>
                    {v.driveUrl ? (
                      <a
                        href={v.driveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#176B87] text-[#176B87] bg-white hover:bg-[#176B87]/5 shrink-0 font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Buka Drive</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDownload(activeDoc.id, v.id)}
                        className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 shrink-0"
                      >
                        Unduh
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Review History */}
            {activeDoc.reviews.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-2">Riwayat Review QA/QC</h3>
                <div className="space-y-2">
                  {activeDoc.reviews.map((r) => (
                    <div key={r.id} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          {r.reviewerName} (v{r.versionNumber})
                        </span>
                        <StatusBadge
                          tone={r.decision === 'APPROVED' ? 'success' : 'danger'}
                          label={r.decision}
                          compact
                        />
                      </div>
                      <p className="text-slate-700 mt-1">{r.remark}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Single Upload Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title={upDocId ? 'Unggah Versi Baru Dokumen' : 'Unggah Dokumen Inti'}
        subtitle="Jika cycle tidak dipilih, sistem akan mencocokkan kode alat dari nama file atau memasukkannya ke Inbox."
      >
        <form onSubmit={handleSingleUpload} className="space-y-3 text-xs">
          {!upDocId && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Inspection Cycle (Opsional)</label>
              <select
                value={upCycleId}
                onChange={(e) => setUpCycleId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Deteksi otomatis dari nama berkas / Masuk Inbox</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.equipmentCode} — {c.equipmentName} ({c.area})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kategori Inti</label>
              <select
                value={upCat}
                onChange={(e) => setUpCat(e.target.value as DocumentCategory)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {(Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            {upCat === 'FOTO' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Sub-Kategori Foto</label>
                <select
                  value={upPhotoCat}
                  onChange={(e) => setUpPhotoCat(e.target.value as PhotoCategory)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {(Object.keys(PHOTO_CATEGORY_LABELS) as PhotoCategory[]).map((pk) => (
                    <option key={pk} value={pk}>
                      {pk}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Pilih Berkas (PDF, DOCX, XLSX, JPG/PNG)</label>
            <input
              type="file"
              required
              onChange={(e) => setUpFile(e.target.files?.[0] || null)}
              className="w-full text-xs"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Catatan Versi</label>
            <input
              type="text"
              value={upNotes}
              onChange={(e) => setUpNotes(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" disabled={submitting || !upFile} className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              {submitting ? 'Mengunggah...' : 'Unggah'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Upload Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Upload & Pemetaan Otomatis"
        subtitle="Sistem memeriksa duplikat SHA-256, menamai berkas baku otomatis, dan menampung berkas ambigu di Inbox."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleBulkUpload} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Pilih Banyak Berkas Sekaligus</label>
            <input
              type="file"
              multiple
              onChange={(e) => {
                setBulkFiles(Array.from(e.target.files || []));
                setBulkReport(null);
              }}
              className="w-full text-xs"
            />
            {bulkFiles.length > 0 && (
              <p className="text-slate-500 mt-1">{bulkFiles.length} berkas siap diproses.</p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBulkOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Tutup
            </button>
            <button
              type="submit"
              disabled={submitting || bulkFiles.length === 0}
              className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
            >
              {submitting ? 'Memproses...' : 'Mulai Bulk Ingest'}
            </button>
          </div>

          {bulkReport && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-semibold text-slate-900">
                Laporan Hasil Bulk Upload ({bulkReport.length} berkas)
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                {bulkReport.map((item, idx) => (
                  <div key={idx} className="p-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-slate-900 truncate">{item.fileName}</p>
                      <p className="text-[11px] text-slate-600">{item.message}</p>
                    </div>
                    <StatusBadge
                      tone={
                        item.status === 'AUTO_MAPPED'
                          ? 'success'
                          : item.status === 'INBOX'
                          ? 'warning'
                          : 'danger'
                      }
                      label={item.status}
                      compact
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      </Modal>

      {/* Map Inbox Modal */}
      <Modal
        open={Boolean(mapDoc)}
        onClose={() => setMapDoc(null)}
        title="Petakan Berkas Inbox ke Cycle"
        subtitle={mapDoc?.namaAsli}
      >
        {mapDoc && (
          <form onSubmit={handleMapInbox} className="space-y-3 text-xs">
            {mapDoc.candidateSuggestions && mapDoc.candidateSuggestions.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <p className="font-semibold text-slate-700">Kandidat yang Cocok:</p>
                <div className="flex flex-wrap gap-1.5">
                  {mapDoc.candidateSuggestions.map((cand) => (
                    <button
                      key={cand.cycleId}
                      type="button"
                      onClick={() => setMapCycleId(cand.cycleId)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-mono ${
                        mapCycleId === cand.cycleId
                          ? 'border-[#123B63] bg-[#123B63] text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {cand.equipmentCode} ({Math.round(cand.score * 100)}%)
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block font-medium text-slate-700 mb-1">Inspection Cycle Tujuan</label>
              <select
                value={mapCycleId}
                onChange={(e) => setMapCycleId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.equipmentCode} — {c.equipmentName} ({c.area})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Kategori Inti</label>
                <select
                  value={mapCat}
                  onChange={(e) => setMapCat(e.target.value as DocumentCategory)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {(Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              {mapCat === 'FOTO' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Sub-Kategori Foto</label>
                  <select
                    value={mapPhotoCat}
                    onChange={(e) => setMapPhotoCat(e.target.value as PhotoCategory)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                  >
                    {(Object.keys(PHOTO_CATEGORY_LABELS) as PhotoCategory[]).map((pk) => (
                      <option key={pk} value={pk}>
                        {pk}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMapDoc(null)} className="px-4 py-2 rounded-lg border border-slate-300">
                Batal
              </button>
              <button type="submit" disabled={submitting || !mapCycleId} className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
                Petakan & Beri Nama Baku
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* PM Official Correction Modal */}
      <Modal
        open={correctModalOpen}
        onClose={() => setCorrectModalOpen(false)}
        title="Koreksi Resmi PM atas Dokumen FINAL"
        subtitle="Versi FINAL lama ditandai SUPERSEDED dan versi koreksi masuk sebagai revisi resmi."
      >
        <form onSubmit={handleCorrectFinal} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Alasan Koreksi Resmi (Wajib)</label>
            <textarea
              rows={2}
              required
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              placeholder="Contoh: Koreksi nomor seri pada lampiran hasil ukur"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Berkas Pengganti</label>
            <input
              type="file"
              required
              onChange={(e) => setCorrectFile(e.target.files?.[0] || null)}
              className="w-full text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCorrectModalOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" disabled={submitting || !correctFile} className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              Simpan Koreksi Resmi
            </button>
          </div>
        </form>
      </Modal>
      {/* Google Drive Link & Upload Modal */}
      <Modal
        open={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        title={driveDocId ? 'Perbarui Versi dengan Link Google Drive' : 'Tautkan Lampiran Google Drive'}
        subtitle="Tempel URL Google Drive langsung atau unggah berkas ke Google Drive Anda untuk ditautkan ke dokumen ini."
      >
        <form onSubmit={handleLinkDriveUrl} className="space-y-3 text-xs">
          {!driveDocId && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Inspection Cycle (Opsional)</label>
              <select
                value={driveCycleId}
                onChange={(e) => setDriveCycleId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Masuk ke Inbox Dokumen (_inbox)</option>
                {cycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.equipmentCode} — {c.equipmentName} ({c.area})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Kategori Inti</label>
              <select
                value={driveCat}
                onChange={(e) => setDriveCat(e.target.value as DocumentCategory)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {(Object.keys(DOCUMENT_CATEGORY_LABELS) as DocumentCategory[]).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            {driveCat === 'FOTO' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Sub-Kategori Foto</label>
                <select
                  value={drivePhotoCat}
                  onChange={(e) => setDrivePhotoCat(e.target.value as PhotoCategory)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  {(Object.keys(PHOTO_CATEGORY_LABELS) as PhotoCategory[]).map((pk) => (
                    <option key={pk} value={pk}>
                      {pk}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Judul Lampiran (Opsional)</label>
            <input
              type="text"
              value={driveTitle}
              onChange={(e) => setDriveTitle(e.target.value)}
              placeholder="Contoh: Foto Nameplate atau Draft Laporan Boiler"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-slate-700">Link Google Drive</label>
              <label className="inline-flex items-center gap-1 text-[11px] text-[#176B87] hover:underline cursor-pointer font-medium">
                <Upload className="w-3 h-3" />
                <span>Atau pilih file untuk diunggah ke Drive</span>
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
            <input
              type="url"
              required
              value={driveUrlInput}
              onChange={(e) => setDriveUrlInput(e.target.value)}
              placeholder="https://drive.google.com/file/d/..."
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Catatan Versi (Opsional)</label>
            <input
              type="text"
              value={driveNotes}
              onChange={(e) => setDriveNotes(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDriveModalOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !driveUrlInput.trim()}
              className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Link Google Drive'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Upload to Google Drive Modal */}
      <Modal
        open={Boolean(pendingDriveFile)}
        onClose={() => setPendingDriveFile(null)}
        title="Konfirmasi Upload ke Google Drive"
        subtitle="Berkas akan diunggah ke akun Google Drive Anda dan tautannya disimpan ke aplikasi."
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Apakah Anda yakin ingin mengunggah berkas <strong>{pendingDriveFile?.name}</strong> ke Google Drive
            Anda dan menautkannya pada kategori <strong>{driveCat}</strong>?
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
  );
}
