import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import {
  AuditLogRecord,
  CloseYearChecklistResult,
  ContractYear,
  DiagnosticRuleRecord,
  FormDefinition,
  LINEAR_STAGES,
  LinearStage,
  Role,
  STAGE_METADATA,
  User,
} from '../../shared/types';
import { apiRequest } from '../lib/api';
import { formatWibDateTime, getRoleLabel } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SkeletonTable, UnauthorizedState } from '../components/ui/States';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Modal } from '../components/ui/Overlay';

// ==========================================
// 1. USERS & ROLES (7 ROLES + RESET PASSWORD)
// ==========================================
export function UsersPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Role>('INSPEKTOR');
  const [password, setPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<User[]>('/api/users');
      setUsers(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN' || user?.role === 'PM') loadUsers();
  }, [user?.role, loadUsers]);

  if (user?.role !== 'ADMIN' && user?.role !== 'PM') {
    return <UnauthorizedState message="Halaman Users & Roles hanya dapat diakses oleh ADMIN dan PM." />;
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (password.length < 10) {
      setFormErr('Kata sandi baru minimal 10 karakter sesuai kebijakan keamanan.');
      return;
    }
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({ username, email, fullName, role, password, mustChangePassword }),
      });
      pushToast({ type: 'success', title: 'Akun pengguna berhasil dibuat' });
      setCreateOpen(false);
      setUsername('');
      setEmail('');
      setFullName('');
      setPassword('');
      loadUsers();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Gagal membuat akun.');
    }
  };

  const toggleStatus = async (u: User) => {
    const next = u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await apiRequest(`/api/users/${u.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    pushToast({ type: 'success', title: `Status ${u.username} diubah menjadi ${next}` });
    loadUsers();
  };

  const handleResetPassword = async (u: User) => {
    const res = await apiRequest<{ user: User; tempPassword: string }>(`/api/users/${u.id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    pushToast({
      type: 'success',
      title: `Kata sandi ${u.username} direset`,
      message: `Sandi sementara: ${res.data.tempPassword} (wajib ganti saat login).`,
    });
    loadUsers();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Users & Roles (7 Role RBAC)</h1>
          <p className="text-xs text-slate-600 mt-1">
            Manajemen akun pengguna, penegakan kata sandi minimal 10 karakter, dan reset kata sandi.
          </p>
        </div>
        {user.role === 'ADMIN' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#123B63] text-white text-xs font-medium"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Pengguna</span>
          </button>
        )}
      </div>

      {loading ? (
        <SkeletonTable rows={5} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Nama Lengkap</th>
                <th className="px-4 py-2.5 text-left font-semibold">Username & Email</th>
                <th className="px-4 py-2.5 text-left font-semibold">Role</th>
                <th className="px-4 py-2.5 text-left font-semibold">Status & Keamanan</th>
                {user.role === 'ADMIN' && <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{u.fullName}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-slate-800">{u.username}</span>
                    <span className="block text-[11px] text-slate-500">{u.email}</span>
                  </td>
                  <td className="px-4 py-2.5">{getRoleLabel(u.role)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={u.status === 'ACTIVE' ? 'success' : 'neutral'} label={u.status} compact />
                      {u.mustChangePassword && <StatusBadge tone="warning" label="Wajib Ganti Sandi" compact />}
                    </div>
                  </td>
                  {user.role === 'ADMIN' && (
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleResetPassword(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Reset Sandi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(u)}
                        className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                      >
                        {u.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tambah Pengguna Baru">
        <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
          {formErr && (
            <div className="p-2.5 rounded border border-[#B42318]/30 bg-[#B42318]/10 text-[#911B12]">{formErr}</div>
          )}
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Username</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="ADMIN">ADMIN</option>
                <option value="PM">PM</option>
                <option value="KOORDINATOR">KOORDINATOR</option>
                <option value="INSPEKTOR">INSPEKTOR</option>
                <option value="QAQC">QAQC</option>
                <option value="DOC_CONTROLLER">DOC_CONTROLLER</option>
                <option value="KLIEN">KLIEN</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Kata Sandi Sementara (Min. 10 karakter)</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={mustChangePassword}
              onChange={(e) => setMustChangePassword(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Wajibkan ganti kata sandi saat login pertama</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              Simpan Pengguna
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==========================================
// 2. CONTRACT YEARS LIFECYCLE & OPEN NEXT YEAR WIZARD
// ==========================================
export function ContractYearsPage() {
  const { user, refreshMeta } = useAuth();
  const { pushToast } = useToast();
  const [years, setYears] = useState<ContractYear[]>([]);
  const [selectedYear, setSelectedYear] = useState(2026);
  const [checklist, setChecklist] = useState<CloseYearChecklistResult | null>(null);
  const [loading, setLoading] = useState(true);

  const [reopenTarget, setReopenTarget] = useState<number | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  const [wizardOpen, setWizardOpen] = useState(false);
  const [newYear, setNewYear] = useState(2027);
  const [newTargetDate, setNewTargetDate] = useState('2027-12-20');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, chkRes] = await Promise.all([
        apiRequest<{ contractYears: ContractYear[] }>('/api/settings'),
        apiRequest<CloseYearChecklistResult>(`/api/contract-years/${selectedYear}/close-checklist`),
      ]);
      setYears(settingsRes.data.contractYears);
      setChecklist(chkRes.data);
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    if (user?.role === 'ADMIN' || user?.role === 'PM') loadData();
  }, [user?.role, loadData]);

  if (user?.role !== 'ADMIN' && user?.role !== 'PM') {
    return <UnauthorizedState message="Siklus tahun kontrak hanya dapat dikelola oleh ADMIN dan PM." />;
  }

  const handleCloseYear = async (year: number) => {
    try {
      await apiRequest(`/api/contract-years/${year}/close`, { method: 'POST' });
      pushToast({ type: 'success', title: `Tahun kontrak ${year} ditutup & dibekukan` });
      await refreshMeta();
      await loadData();
    } catch (err) {
      pushToast({ type: 'error', title: 'Checklist tutup tahun belum terpenuhi', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleReopenYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    try {
      await apiRequest(`/api/contract-years/${reopenTarget}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ reason: reopenReason }),
      });
      pushToast({ type: 'success', title: `Tahun kontrak ${reopenTarget} dibuka kembali` });
      setReopenTarget(null);
      setReopenReason('');
      await refreshMeta();
      await loadData();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal membuka kembali tahun', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleRunOpenWizard = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        contractYear: ContractYear;
        createdCycles: number;
        carriedOverFindings: number;
      }>(`/api/contract-years/${selectedYear}/open-wizard`, {
        method: 'POST',
        body: JSON.stringify({ newYear, targetEndDate: newTargetDate }),
      });
      pushToast({
        type: 'success',
        title: `Tahun Kontrak ${newYear} berhasil dibuka`,
        message: `${res.data.createdCycles} cycle dibuat · ${res.data.carriedOverFindings} temuan carried-over dipindahkan.`,
      });
      setWizardOpen(false);
      await refreshMeta();
      await loadData();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal membuka tahun kontrak baru', message: err instanceof Error ? err.message : '' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Siklus Tahun Kontrak (Multi-Year)</h1>
          <p className="text-xs text-slate-600 mt-1">
            Tutup buku tahun kontrak dengan checklist 6 syarat, pembukaan kembali dengan alasan audit, dan Wizard Buka
            Tahun Baru.
          </p>
        </div>

        {user.role === 'PM' && (
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#123B63] text-white text-xs font-medium"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>Wizard Buka Tahun Baru</span>
          </button>
        )}
      </div>

      {loading ? (
        <SkeletonTable rows={5} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="font-display text-sm font-semibold text-slate-900">Daftar Tahun Kontrak</h2>
            <div className="space-y-2 text-xs">
              {years.map((cy) => (
                <div
                  key={cy.id}
                  onClick={() => setSelectedYear(cy.year)}
                  className={`p-3.5 rounded-lg border cursor-pointer flex items-center justify-between gap-3 ${
                    selectedYear === cy.year ? 'border-[#123B63] bg-[#123B63]/5' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <p className="font-mono text-sm font-semibold text-[#123B63]">Tahun Kontrak {cy.year}</p>
                    <p className="text-[11px] text-slate-500">Target selesai: {cy.targetEndDate}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      tone={cy.status === 'OPEN' ? 'success' : 'neutral'}
                      label={cy.status}
                      compact
                    />
                    {cy.status === 'CLOSED' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReopenTarget(cy.year);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px]"
                      >
                        <Unlock className="w-3 h-3" />
                        <span>Reopen</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Checklist Syarat Tutup Tahun ({selectedYear})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Seluruh 6 syarat wajib lulus sebelum dokumen diarsipkan dan tahun dikunci CLOSED.
                </p>
              </div>
              {user.role === 'PM' && years.find((y) => y.year === selectedYear)?.status === 'OPEN' && (
                <button
                  type="button"
                  disabled={!checklist?.canClose}
                  onClick={() => handleCloseYear(selectedYear)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#123B63] text-white font-medium disabled:opacity-40"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Tutup & Bekukan Tahun</span>
                </button>
              )}
            </div>

            {checklist && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {checklist.items.map((it) => (
                  <div key={it.key} className="p-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {it.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2E7D5B] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#B42318] shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-medium text-slate-900">{it.label}</p>
                        <p className={`text-[11px] mt-0.5 ${it.passed ? 'text-[#1F5C41]' : 'text-[#911B12]'}`}>
                          {it.detail}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">{it.key}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reopen Modal */}
      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title={`Buka Kembali Tahun Kontrak ${reopenTarget}`}
        subtitle="Tercatat permanen di Audit Log beserta alasan persetujuan PM/ADMIN."
      >
        <form onSubmit={handleReopenYear} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Alasan Pembukaan Kembali (Wajib)</label>
            <textarea
              rows={2}
              required
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReopenTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              Buka Kembali Tahun
            </button>
          </div>
        </form>
      </Modal>

      {/* Open Next Year Wizard Modal */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title="Wizard Buka Tahun Kontrak Baru"
        subtitle={`Menyalin bobot & SLA dari tahun ${selectedYear}, membuat cycle seluruh alat aktif, dan memindahkan temuan CARRIED_OVER.`}
      >
        <form onSubmit={handleRunOpenWizard} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tahun Baru</label>
              <input
                type="number"
                value={newYear}
                onChange={(e) => setNewYear(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Akhir Tahun</label>
              <input
                type="date"
                value={newTargetDate}
                onChange={(e) => setNewTargetDate(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setWizardOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#123B63] text-white font-medium">
              Jalankan Wizard Buka Tahun
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==========================================
// 3. CONTRACT SETTINGS, HEALTH WEIGHTS, 32 RULES & FORM VERSIONS
// ==========================================
export function ContractSettingsPage() {
  const { user, refreshMeta } = useAuth();
  const { pushToast } = useToast();
  const [contractYears, setContractYears] = useState<ContractYear[]>([]);
  const [diagRules, setDiagRules] = useState<DiagnosticRuleRecord[]>([]);
  const [formDefs, setFormDefs] = useState<FormDefinition[]>([]);
  const [selectedYear, setSelectedYear] = useState(2026);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        contractYears: ContractYear[];
        diagRules: DiagnosticRuleRecord[];
        formDefinitions: FormDefinition[];
      }>('/api/settings');
      setContractYears(res.data.contractYears);
      setDiagRules(res.data.diagRules);
      setFormDefs(res.data.formDefinitions);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN' || user?.role === 'PM') loadSettings();
  }, [user?.role, loadSettings]);

  if (user?.role !== 'ADMIN' && user?.role !== 'PM') {
    return <UnauthorizedState message="Pengaturan kontrak & SLA hanya dapat diakses oleh ADMIN dan PM." />;
  }

  const activeConfig = contractYears.find((c) => c.year === selectedYear);

  const updateStageField = (kind: 'stageWeights' | 'stageSlaDays', stage: LinearStage, val: string) => {
    setContractYears((prev) =>
      prev.map((cy) => {
        if (cy.year !== selectedYear) return cy;
        if (kind === 'stageWeights') {
          return { ...cy, stageWeights: { ...cy.stageWeights, [stage]: Number(val) || 0 } };
        }
        return { ...cy, stageSlaDays: { ...cy.stageSlaDays, [stage]: val === '' ? null : Number(val) } };
      })
    );
  };

  const handleSave = async () => {
    if (!activeConfig) return;
    setSaving(true);
    try {
      await apiRequest(`/api/settings/${selectedYear}`, {
        method: 'PUT',
        body: JSON.stringify({
          stageWeights: activeConfig.stageWeights,
          stageSlaDays: activeConfig.stageSlaDays,
          healthWeights: activeConfig.healthWeights,
          targetEndDate: activeConfig.targetEndDate,
        }),
      });
      pushToast({ type: 'success', title: `Konfigurasi tahun ${selectedYear} tersimpan` });
      await refreshMeta();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: DiagnosticRuleRecord) => {
    await apiRequest(`/api/settings/rules/${rule.ruleId}`, {
      method: 'PUT',
      body: JSON.stringify({ active: !rule.active }),
    });
    pushToast({ type: 'success', title: `Aturan ${rule.ruleId} ${!rule.active ? 'diaktifkan' : 'dinonaktifkan'}` });
    loadSettings();
  };

  const handleCreateFormVersion = async (fd: FormDefinition) => {
    const res = await apiRequest<FormDefinition>(`/api/equipment-types/${fd.equipmentTypeId}/form-definitions`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    pushToast({
      type: 'success',
      title: `Versi baru Form ${res.data.equipmentTypeCode} v${res.data.version} dibuat`,
    });
    await refreshMeta();
    loadSettings();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Contract Settings, 32 Rules & Forms</h1>
          <p className="text-xs text-slate-600 mt-1">
            Bobot progres tahap, SLA hari kerja, bobot Contract Health Score, aturan diagnostik, dan versi form inspeksi.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
          >
            {contractYears.map((cy) => (
              <option key={cy.year} value={cy.year}>
                Tahun {cy.year}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-[#123B63] text-white text-xs font-medium"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
          </button>
        </div>
      </div>

      {loading || !activeConfig ? (
        <SkeletonTable rows={6} />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h2 className="text-xs font-semibold text-slate-900">Bobot Progres & SLA per Tahap ({selectedYear})</h2>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2 text-left font-semibold">Tahap Canonical</th>
                    <th className="px-4 py-2 text-right font-semibold">Bobot (%)</th>
                    <th className="px-4 py-2 text-right font-semibold">SLA (Hari Kerja)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {LINEAR_STAGES.map((st) => (
                    <tr key={st}>
                      <td className="px-4 py-2 font-medium text-slate-900">{STAGE_METADATA[st].label}</td>
                      <td className="px-4 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={activeConfig.stageWeights[st]}
                          onChange={(e) => updateStageField('stageWeights', st, e.target.value)}
                          className="w-20 h-8 px-2 text-right rounded border border-slate-300 font-mono"
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <input
                          type="number"
                          min={1}
                          placeholder="—"
                          value={activeConfig.stageSlaDays[st] ?? ''}
                          onChange={(e) => updateStageField('stageSlaDays', st, e.target.value)}
                          className="w-24 h-8 px-2 text-right rounded border border-slate-300 font-mono"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs h-fit">
              <h2 className="font-semibold text-slate-900">Target & Bobot Health Score</h2>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Target Akhir Tahun Kontrak</label>
                <input
                  type="date"
                  value={activeConfig.targetEndDate}
                  onChange={(e) =>
                    setContractYears((prev) =>
                      prev.map((cy) => (cy.year === selectedYear ? { ...cy, targetEndDate: e.target.value } : cy))
                    )
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              {(['progress', 'aging', 'docs', 'quality', 'adherence'] as const).map((hk) => (
                <div key={hk} className="flex items-center justify-between gap-2">
                  <label className="capitalize text-slate-700">Bobot {hk} (%)</label>
                  <input
                    type="number"
                    value={activeConfig.healthWeights[hk]}
                    onChange={(e) =>
                      setContractYears((prev) =>
                        prev.map((cy) =>
                          cy.year === selectedYear
                            ? { ...cy, healthWeights: { ...cy.healthWeights, [hk]: Number(e.target.value) || 0 } }
                            : cy
                        )
                      )
                    }
                    className="w-20 h-8 px-2 text-right rounded border border-slate-300 font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Form Definitions Versioning */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-slate-900">Definisi Form Inspeksi Dinamis (Versioned)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2 text-left font-semibold">Jenis Alat</th>
                    <th className="px-4 py-2 text-left font-semibold">Versi & Efektif</th>
                    <th className="px-4 py-2 text-left font-semibold">Aturan Evaluasi</th>
                    <th className="px-4 py-2 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formDefs.map((fd) => (
                    <tr key={fd.id}>
                      <td className="px-4 py-2 font-medium text-slate-900">
                        <span className="font-mono font-semibold text-[#123B63]">{fd.equipmentTypeCode}</span> —{' '}
                        {fd.equipmentTypeName}
                      </td>
                      <td className="px-4 py-2 font-mono">
                        v{fd.version} ({fd.effectiveFrom}) · {fd.sections.length} bagian
                      </td>
                      <td className="px-4 py-2 text-slate-600 max-w-md truncate">{fd.overallRuleDescription}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleCreateFormVersion(fd)}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 font-medium"
                        >
                          Buat Versi Baru
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 32 Diagnostic Rules Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-slate-900">Katalog 32 Aturan Diagnostik ({diagRules.length})</h2>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2 text-left font-semibold">Kode</th>
                    <th className="px-4 py-2 text-left font-semibold">Kategori & Nama Aturan</th>
                    <th className="px-4 py-2 text-left font-semibold">Kondisi & Target</th>
                    <th className="px-4 py-2 text-left font-semibold">Severity</th>
                    <th className="px-4 py-2 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {diagRules.map((r) => (
                    <tr key={r.ruleId}>
                      <td className="px-4 py-2 font-mono font-semibold text-[#123B63]">{r.ruleId}</td>
                      <td className="px-4 py-2">
                        <p className="font-medium text-slate-900">{r.name}</p>
                        <p className="text-[11px] text-slate-500">{r.category}</p>
                      </td>
                      <td className="px-4 py-2 text-slate-600">
                        {r.conditionText} <span className="text-slate-400">· PIC: {r.targetRole}</span>
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge
                          tone={r.severity === 'HIGH' ? 'danger' : r.severity === 'MEDIUM' ? 'warning' : 'info'}
                          label={r.severity}
                          compact
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(r)}
                          className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                            r.active
                              ? 'border-[#2E7D5B]/30 bg-[#2E7D5B]/10 text-[#1F5C41]'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {r.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 4. AUDIT LOG (APPEND-ONLY + IP ADDRESS)
// ==========================================
export function AuditLogPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user?.role === 'ADMIN' || user?.role === 'PM') {
      apiRequest<AuditLogRecord[]>('/api/audit-logs')
        .then((res) => setLogs(res.data))
        .finally(() => setLoading(false));
    }
  }, [user?.role]);

  if (user?.role !== 'ADMIN' && user?.role !== 'PM') {
    return <UnauthorizedState message="Audit log hanya dapat dilihat oleh ADMIN dan PM." />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">Audit Log (Append-Only)</h1>
        <p className="text-xs text-slate-600 mt-1">
          Jejak aktivitas keamanan, login/lockout, penggantian sandi, perubahan jadwal, dokumen, dan tutup buku tahun.
        </p>
      </div>

      {loading ? (
        <SkeletonTable rows={6} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-semibold">Waktu (WIB)</th>
                <th className="px-4 py-2.5 text-left font-semibold">Aktor & IP</th>
                <th className="px-4 py-2.5 text-left font-semibold">Aksi</th>
                <th className="px-4 py-2.5 text-left font-semibold">Ringkasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                    {formatWibDateTime(l.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-900">{l.actorName}</span>
                    <span className="text-slate-500 ml-1">({l.actorRole})</span>
                    <span className="block font-mono text-[10px] text-slate-400">IP: {l.ipAddress}</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#123B63]">{l.action}</td>
                  <td className="px-4 py-2.5 text-slate-700">{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
