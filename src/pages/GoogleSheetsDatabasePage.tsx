import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Link2,
  LogOut,
  PlusCircle,
  RefreshCw,
} from 'lucide-react';
import { SheetsExportPayload, SheetsImportResult } from '../../shared/types';
import { apiRequest } from '../lib/api';
import { GlobalFilters } from '../hooks/useGlobalFilters';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  extractSpreadsheetId,
  getGoogleAccessToken,
  getGoogleCurrentUser,
  googleLogout,
  googleSignIn,
  initGoogleAuth,
} from '../lib/googleWorkspaceAuth';
import {
  createDatabaseSpreadsheet,
  getSpreadsheetMetadata,
  GoogleApiError,
  pullTabsFromSpreadsheet,
  pushTabsToSpreadsheet,
  SpreadsheetMeta,
} from '../lib/googleSheetsClient';
import { GoogleSignInButton } from '../components/ui/GoogleSignInButton';
import { Modal } from '../components/ui/Overlay';
import { SkeletonTable } from '../components/ui/States';

const STORAGE_SPREADSHEET_ID_KEY = 'dmru_gsheet_db_id';

export function GoogleSheetsDatabasePage({ filters }: { filters: GlobalFilters }) {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getGoogleAccessToken());
  const [googleEmail, setGoogleEmail] = useState<string>(() => getGoogleCurrentUser()?.email || '');
  const [authBusy, setAuthBusy] = useState(false);

  const [savedSheetId, setSavedSheetId] = useState<string>(
    () => localStorage.getItem(STORAGE_SPREADSHEET_ID_KEY) || ''
  );
  const [sheetInput, setSheetInput] = useState<string>(
    () => localStorage.getItem(STORAGE_SPREADSHEET_ID_KEY) || ''
  );
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMeta | null>(null);

  const [snapshot, setSnapshot] = useState<SheetsExportPayload | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastImport, setLastImport] = useState<SheetsImportResult | null>(null);
  const [lastPushAt, setLastPushAt] = useState<string | null>(null);

  // Explicit user confirmation dialogs for mutating/overwriting Workspace data
  const [confirmPushOpen, setConfirmPushOpen] = useState(false);
  const [confirmPullOpen, setConfirmPullOpen] = useState(false);

  const loadSnapshot = useCallback(async () => {
    setLoadingSnapshot(true);
    try {
      const res = await apiRequest<SheetsExportPayload>(
        `/api/sheets-db/export-payload?year=${filters.year}`
      );
      setSnapshot(res.data);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat ringkasan data',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setLoadingSnapshot(false);
    }
  }, [filters.year, pushToast]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    const unsub = initGoogleAuth(
      (gUser) => {
        setNeedsAuth(false);
        setGoogleEmail(gUser.email || gUser.displayName || 'Akun Google Terhubung');
      },
      () => {
        setNeedsAuth(true);
        setGoogleEmail('');
      }
    );
    return () => unsub();
  }, []);

  const refreshSheetMetadata = useCallback(async (id: string, token: string) => {
    if (!id || !token) return;
    try {
      const meta = await getSpreadsheetMetadata(token, id);
      setSheetMeta(meta);
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) {
        setNeedsAuth(true);
      }
    }
  }, []);

  useEffect(() => {
    const token = getGoogleAccessToken();
    if (savedSheetId && token) {
      refreshSheetMetadata(savedSheetId, token);
    }
  }, [savedSheetId, needsAuth, refreshSheetMetadata]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setNeedsAuth(false);
        setGoogleEmail(res.user.email || res.user.displayName || 'Akun Google');
        pushToast({
          type: 'success',
          title: 'Akun Google terhubung',
          message: `Masuk sebagai ${res.user.email || res.user.displayName}`,
        });
        if (savedSheetId) {
          await refreshSheetMetadata(savedSheetId, res.accessToken);
        }
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal masuk dengan Google',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    await googleLogout();
    setNeedsAuth(true);
    setGoogleEmail('');
    setSheetMeta(null);
    pushToast({ type: 'success', title: 'Koneksi akun Google diputus' });
  };

  const ensureToken = (): string | null => {
    const token = getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      pushToast({
        type: 'warning',
        title: 'Perlu Sign in with Google',
        message: 'Silakan hubungkan akun Google Anda terlebih dahulu.',
      });
      return null;
    }
    return token;
  };

  const handleCreateNewSpreadsheet = async () => {
    const token = ensureToken();
    if (!token || !snapshot) return;
    setSyncing(true);
    try {
      const title = `Database Riksa Uji PT Semen Padang (${filters.year})`;
      const created = await createDatabaseSpreadsheet(
        token,
        title,
        snapshot.tabs.map((t) => t.title)
      );
      const updatedMeta = await pushTabsToSpreadsheet(token, created.spreadsheetId, snapshot.tabs);
      localStorage.setItem(STORAGE_SPREADSHEET_ID_KEY, updatedMeta.spreadsheetId);
      setSavedSheetId(updatedMeta.spreadsheetId);
      setSheetInput(updatedMeta.spreadsheetId);
      setSheetMeta(updatedMeta);
      setLastPushAt(new Date().toISOString());
      pushToast({
        type: 'success',
        title: 'Google Spreadsheet baru dibuat & diisi',
        message: updatedMeta.title,
      });
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) setNeedsAuth(true);
      pushToast({
        type: 'error',
        title: 'Gagal membuat Google Spreadsheet',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleConnectExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = ensureToken();
    if (!token) return;
    const id = extractSpreadsheetId(sheetInput);
    if (!id) return;
    setSyncing(true);
    try {
      const meta = await getSpreadsheetMetadata(token, id);
      localStorage.setItem(STORAGE_SPREADSHEET_ID_KEY, meta.spreadsheetId);
      setSavedSheetId(meta.spreadsheetId);
      setSheetInput(meta.spreadsheetId);
      setSheetMeta(meta);
      pushToast({
        type: 'success',
        title: 'Spreadsheet berhasil ditautkan',
        message: `${meta.title} (${meta.sheetTitles.length} tab)`,
      });
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) setNeedsAuth(true);
      pushToast({
        type: 'error',
        title: 'Spreadsheet tidak dapat diakses',
        message: err instanceof Error ? err.message : 'Pastikan link/ID benar dan akun Anda memiliki akses edit.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const executePushToSheets = async () => {
    const token = ensureToken();
    if (!token || !savedSheetId) return;
    setConfirmPushOpen(false);
    setSyncing(true);
    try {
      const freshRes = await apiRequest<SheetsExportPayload>(
        `/api/sheets-db/export-payload?year=${filters.year}`
      );
      setSnapshot(freshRes.data);
      const updatedMeta = await pushTabsToSpreadsheet(token, savedSheetId, freshRes.data.tabs);
      setSheetMeta(updatedMeta);
      setLastPushAt(new Date().toISOString());
      pushToast({
        type: 'success',
        title: 'Database berhasil disimpan ke Google Sheets',
        message: `${freshRes.data.tabs.length} tab diperbarui pada ${updatedMeta.title}`,
      });
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) setNeedsAuth(true);
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan ke Google Sheets',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSyncing(false);
    }
  };

  const executePullFromSheets = async () => {
    const token = ensureToken();
    if (!token || !savedSheetId || !snapshot) return;
    setConfirmPullOpen(false);
    setSyncing(true);
    try {
      const { meta, tabs } = await pullTabsFromSpreadsheet(
        token,
        savedSheetId,
        snapshot.tabs.map((t) => t.title)
      );
      setSheetMeta(meta);
      const importRes = await apiRequest<SheetsImportResult>('/api/sheets-db/import-payload', {
        method: 'POST',
        body: JSON.stringify({ tabs, year: filters.year }),
      });
      setLastImport(importRes.data);
      await loadSnapshot();
      pushToast({
        type: 'success',
        title: 'Data berhasil dimuat dari Google Sheets',
        message: `${importRes.data.updatedCycles} cycle diperbarui, ${importRes.data.createdDriveLinks} link Drive ditambahkan.`,
      });
    } catch (err) {
      if (err instanceof GoogleApiError && err.status === 401) setNeedsAuth(true);
      pushToast({
        type: 'error',
        title: 'Gagal memuat dari Google Sheets',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSyncing(false);
    }
  };

  const isReadOnly = user?.role === 'KLIEN';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Database (Google)</h1>
          <p className="text-xs text-slate-600 mt-1">
            Hubungkan aplikasi dengan Google Sheets sebagai database operasional dan gunakan tautan Google Drive untuk seluruh lampiran berkas.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSnapshot}
          disabled={loadingSnapshot}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingSnapshot ? 'animate-spin' : ''}`} />
          <span>Muat Ulang Ringkasan</span>
        </button>
      </div>

      {/* Google Account Connection Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#123B63]/10 text-[#123B63] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">Koneksi Akun Google Workspace</h2>
            {needsAuth ? (
              <p className="text-xs text-slate-600 mt-0.5">
                Masuk dengan akun Google Anda agar aplikasi dapat membaca/menulis Google Sheets serta menautkan file Google Drive.
              </p>
            ) : (
              <p className="text-xs text-[#1F5C41] font-medium mt-0.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Terhubung sebagai {googleEmail}</span>
              </p>
            )}
          </div>
        </div>

        <div>
          {needsAuth ? (
            <GoogleSignInButton onClick={handleGoogleSignIn} disabled={authBusy} />
          ) : (
            <button
              type="button"
              onClick={handleGoogleDisconnect}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Putuskan Akun Google</span>
            </button>
          )}
        </div>
      </div>

      {/* Spreadsheet Target & Sync Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#176B87]" />
            <h2 className="font-display text-sm font-semibold text-slate-900">File Google Spreadsheet Database</h2>
          </div>

          <form onSubmit={handleConnectExisting} className="space-y-2 text-xs">
            <label className="block font-medium text-slate-700">
              Tempel Link Google Sheet atau Spreadsheet ID yang sudah ada
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={sheetInput}
                onChange={(e) => setSheetInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/1abc.../edit"
                className="flex-1 min-w-[220px] h-9 px-3 rounded-lg border border-slate-300 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={syncing || needsAuth || !sheetInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 font-medium text-slate-700"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Hubungkan Sheet</span>
              </button>
            </div>
          </form>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-600">Belum punya file spreadsheet?</span>
            <button
              type="button"
              disabled={syncing || needsAuth || isReadOnly || !snapshot}
              onClick={handleCreateNewSpreadsheet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#176B87] hover:bg-[#12556C] disabled:opacity-50 text-white font-medium"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Buat Spreadsheet Database Baru ({filters.year})</span>
            </button>
          </div>

          {savedSheetId && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] text-slate-500">Spreadsheet Aktif</p>
                  <p className="font-semibold text-slate-900">
                    {sheetMeta?.title || 'Spreadsheet Terhubung'}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 mt-0.5">ID: {savedSheetId}</p>
                </div>
                <a
                  href={sheetMeta?.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${savedSheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#123B63] text-[#123B63] hover:bg-[#123B63]/5 font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka di Google Sheets</span>
                </a>
              </div>
              {sheetMeta && (
                <p className="text-[11px] text-slate-600">
                  Tab terdeteksi: {sheetMeta.sheetTitles.join(', ')}
                </p>
              )}
              {lastPushAt && (
                <p className="text-[11px] text-[#1F5C41]">
                  Terakhir disimpan ke Google Sheets: {new Date(lastPushAt).toLocaleString('id-ID')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Two-Way Sync Actions */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold text-slate-900">Sinkronisasi Data</h2>
          <p className="text-xs text-slate-600">
            Seluruh penulisan atau pembacaan ulang ke Google Sheets meminta konfirmasi Anda terlebih dahulu agar data tetap aman.
          </p>

          <div className="space-y-3">
            <button
              type="button"
              disabled={syncing || needsAuth || !savedSheetId || isReadOnly}
              onClick={() => setConfirmPushOpen(true)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-50 text-white text-xs font-medium"
            >
              <span className="inline-flex items-center gap-2">
                <ArrowUpFromLine className="w-4 h-4" />
                <span>Simpan Database ke Google Sheets</span>
              </span>
              <span className="text-white/75">6 Tab</span>
            </button>

            <button
              type="button"
              disabled={syncing || needsAuth || !savedSheetId || isReadOnly}
              onClick={() => setConfirmPullOpen(true)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-medium"
            >
              <span className="inline-flex items-center gap-2">
                <ArrowDownToLine className="w-4 h-4 text-[#176B87]" />
                <span>Muat Perubahan dari Google Sheets</span>
              </span>
              <span className="text-slate-500">Pull</span>
            </button>
          </div>

          {lastImport && (
            <div className="rounded-lg border border-[#2E7D5B]/30 bg-[#2E7D5B]/5 p-3 text-xs text-slate-700 space-y-1">
              <p className="font-semibold text-[#1F5C41]">Hasil Muat dari Google Sheets:</p>
              <p>Cycle diperbarui: {lastImport.updatedCycles} · Cycle baru: {lastImport.createdCycles}</p>
              <p>Link Drive baru: {lastImport.createdDriveLinks} · Dokumen diperbarui: {lastImport.updatedDocuments}</p>
              <p>Milestone baru: {lastImport.createdMilestones} · Temuan baru: {lastImport.createdFindings}</p>
            </div>
          )}
        </div>
      </div>

      {/* Preview of Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Struktur Tab Database (Google) (Tahun {filters.year})
          </h2>
          <FolderOpen className="w-4 h-4 text-slate-400" />
        </div>

        {loadingSnapshot || !snapshot ? (
          <SkeletonTable rows={4} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {snapshot.tabs.map((tab) => (
              <div key={tab.title} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                <p className="font-mono font-semibold text-[#123B63]">{tab.title}</p>
                <p className="text-slate-600">{Math.max(0, tab.rows.length - 1)} baris data</p>
                <p className="text-[11px] text-slate-500 truncate">
                  Kolom: {(tab.rows[0] || []).slice(0, 4).join(', ')}...
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Confirmation Modal: Push to Google Sheets */}
      <Modal
        open={confirmPushOpen}
        onClose={() => setConfirmPushOpen(false)}
        title="Konfirmasi Simpan ke Google Sheets"
        subtitle="Tindakan ini akan memperbarui isi spreadsheet di akun Google Anda."
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Apakah Anda yakin ingin menimpa dan memperbarui data di spreadsheet{' '}
            <strong>{sheetMeta?.title || savedSheetId}</strong> dengan data terbaru dari aplikasi (Tahun {filters.year})?
          </p>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-semibold text-slate-900">Tab yang akan diperbarui (6 tab):</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Rekap_Jenis_Alat</li>
              <li>Pipeline_Pekerjaan ({snapshot?.counts.equipmentCycles || 0} unit)</li>
              <li>Jadwal_Inspeksi ({snapshot?.counts.schedules || 0} jadwal)</li>
              <li>Milestone_7_10 ({snapshot?.counts.milestones || 0} catatan)</li>
              <li>Dokumen_Link_Drive ({snapshot?.counts.documents || 0} dokumen/link)</li>
              <li>Temuan_K3 ({snapshot?.counts.findings || 0} temuan)</li>
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmPushOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executePushToSheets}
              className="px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white font-medium"
            >
              Ya, Simpan ke Google Sheets
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirmation Modal: Pull from Google Sheets */}
      <Modal
        open={confirmPullOpen}
        onClose={() => setConfirmPullOpen(false)}
        title="Konfirmasi Muat Data dari Google Sheets"
        subtitle="Data di aplikasi akan diperbarui sesuai isi spreadsheet."
      >
        <div className="space-y-4 text-xs text-slate-700">
          <p>
            Apakah Anda yakin ingin membaca dan menerapkan perubahan dari spreadsheet{' '}
            <strong>{sheetMeta?.title || savedSheetId}</strong> ke dalam aplikasi?
          </p>
          <p className="text-slate-500">
            Tahap pekerjaan, PIC, link Google Drive lampiran, milestone 7–10, dan temuan baru dari Sheet akan disinkronkan ke aplikasi.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmPullOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executePullFromSheets}
              className="px-4 py-2 rounded-lg bg-[#176B87] hover:bg-[#12556C] text-white font-medium"
            >
              Ya, Muat dari Google Sheets
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
