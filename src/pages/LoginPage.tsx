import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle, ArrowRight, KeyRound, LogOut, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiClientError } from '../lib/api';

const DEMO_ROLES = [
  { role: 'PM', label: 'Project Manager', identifier: 'pm.budi' },
  { role: 'ADMIN', label: 'Administrator', identifier: 'admin' },
  { role: 'KOORDINATOR', label: 'Koordinator Jadwal', identifier: 'koordinator' },
  { role: 'INSPEKTOR', label: 'Inspektor (Ogie)', identifier: 'insp.ogie' },
  { role: 'QAQC', label: 'QA/QC Reviewer', identifier: 'qaqc.siti' },
  { role: 'DOC_CONTROLLER', label: 'Document Controller', identifier: 'doc.control' },
  { role: 'KLIEN', label: 'Klien (Unit SHE)', identifier: 'client.she' },
  { role: 'LOGIN PERTAMA', label: 'Wajib Ganti Sandi', identifier: 'temp.baru' },
];

export function LoginPage({ onSuccess }: { onSuccess: (role: string) => void }) {
  const { login, register, sessionExpiredNotice, clearSessionNotice, isLoadingAuth } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(false);

  // Register state
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLockedOut, setIsLockedOut] = useState(false);
  const [showDemoList, setShowDemoList] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setErrorMsg(null);
    setIsLockedOut(false);
    clearSessionNotice();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLockedOut(false);
    clearSessionNotice();

    if (!identifier.trim() || !password) {
      setErrorMsg('Email/username dan kata sandi wajib diisi.');
      return;
    }

    try {
      const u = await login(identifier.trim(), password);
      onSuccess(u.role);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setIsLockedOut(err.status === 423);
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal terhubung ke layanan autentikasi. Silakan coba lagi.');
      }
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLockedOut(false);
    clearSessionNotice();

    if (!regFullName.trim() || !regUsername.trim() || !regEmail.trim() || !regPassword) {
      setErrorMsg('Semua kolom pendaftaran wajib diisi.');
      return;
    }
    if (regPassword.length < 10) {
      setErrorMsg('Kata sandi minimal 10 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    try {
      const u = await register({
        fullName: regFullName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim(),
        password: regPassword,
      });
      onSuccess(u.role);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Gagal mendaftarkan akun baru. Silakan coba lagi.');
      }
    }
  };

  const fillDemo = (id: string) => {
    setMode('login');
    setIdentifier(id);
    setPassword('RiksaUji2026!');
    setErrorMsg(null);
    setIsLockedOut(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F8FA] p-6 sm:p-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-center gap-3.5">
          <img
            src="/assets/sucofindo-logo.png"
            alt="SUCOFINDO"
            className="h-11 w-auto object-contain shrink-0"
          />
          <div>
            <p className="font-display font-semibold text-base tracking-tight text-slate-900">
              Sertifikasi K3 Cab Padang
            </p>
            <p className="text-xs text-slate-500">Monitoring Riksa Uji Peralatan Industri (v2.0)</p>
          </div>
        </div>

        <div className="w-full rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between gap-3 mb-5">
            <h1 className="font-display text-xl font-semibold text-slate-900">
              {mode === 'login' ? 'Login' : 'Daftar Akun Baru'}
            </h1>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  mode === 'login' ? 'bg-white text-[#123B63] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  mode === 'register' ? 'bg-white text-[#123B63] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daftar
              </button>
            </div>
          </div>

          {sessionExpiredNotice && (
            <div className="mb-4 rounded-lg border border-[#B7791F]/30 bg-[#B7791F]/10 p-3 flex items-start gap-2.5 text-xs text-[#8F5B12]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{sessionExpiredNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className={`mb-4 rounded-lg border p-3 flex items-start gap-2.5 text-xs ${
                isLockedOut
                  ? 'border-[#B42318]/40 bg-[#B42318]/15 text-[#911B12] font-medium'
                  : 'border-[#B42318]/30 bg-[#B42318]/10 text-[#911B12]'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email atau Username
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Contoh: pm.budi atau koordinator@riksauji.co.id"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center text-xs">
                <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberSession}
                    onChange={(e) => setRememberSession(e.target.checked)}
                    className="rounded border-slate-300 text-[#123B63] focus:ring-[#2F80C0]"
                  />
                  <span>Ingat sesi di tab ini</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isLoadingAuth}
                className="w-full h-10 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <span>{isLoadingAuth ? 'Memverifikasi...' : 'Masuk'}</span>
                {!isLoadingAuth && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  autoFocus
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  placeholder="Contoh: Rahmad Hidayat"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-username" className="block text-xs font-medium text-slate-700 mb-1">
                    Username
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    autoComplete="username"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="rahmad.h"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="nama@perusahaan.co.id"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Kata Sandi (Min. 10 karakter)
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showRegPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimal 10 karakter"
                    className="w-full h-9 pl-3 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    aria-label={showRegPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reg-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Konfirmasi Kata Sandi
                </label>
                <input
                  id="reg-confirm-password"
                  type={showRegPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
                />
              </div>

              <button
                type="submit"
                disabled={isLoadingAuth}
                className="w-full h-10 rounded-lg bg-[#123B63] hover:bg-[#0F3152] disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>{isLoadingAuth ? 'Mendaftarkan...' : 'Daftar Akun'}</span>
              </button>
            </form>
          )}

          {/* Collapsible Role Quick-Fill */}
          <div className="mt-6 pt-5 border-t border-slate-200 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowDemoList((p) => !p)}
                className="font-medium text-[#176B87] hover:underline"
              >
                {showDemoList ? 'Sembunyikan daftar akun simulasi' : 'Pilih akun simulasi peran (7 Role RBAC)'}
              </button>
              <button
                type="button"
                onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                className="font-medium text-slate-600 hover:text-[#123B63] hover:underline"
              >
                {mode === 'login' ? 'Belum punya akun? Daftar' : 'Sudah punya akun? Login'}
              </button>
            </div>

            {showDemoList && (
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ROLES.map((item) => (
                  <button
                    key={item.identifier}
                    type="button"
                    onClick={() => fillDemo(item.identifier)}
                    className="text-left px-2.5 py-2 rounded-lg border border-slate-200 hover:border-[#2F80C0] hover:bg-slate-50 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900">{item.role}</p>
                    <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForceChangePasswordView({ onCompleted }: { onCompleted: (role: string) => void }) {
  const { user, changePassword, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword.length < 10) {
      setErrorMsg('Kata sandi baru minimal 10 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setSaving(true);
    try {
      const updated = await changePassword(currentPassword, newPassword);
      onCompleted(updated.role);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F8FA] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#B7791F]/15 text-[#8F5B12] flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg font-semibold text-slate-900">Ganti Kata Sandi Wajib</h1>
            <p className="text-xs text-slate-600 mt-1">
              Halo <span className="font-semibold text-slate-900">{user?.fullName}</span>. Akun Anda wajib mengganti
              kata sandi default sebelum mengakses workspace.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-[#B42318]/30 bg-[#B42318]/10 p-3 flex items-start gap-2 text-xs text-[#911B12]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Kata Sandi Saat Ini</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Masukkan kata sandi sementara / saat ini"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Kata Sandi Baru (Min. 10 karakter)</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 10 karakter, berbeda dari sebelumnya"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Konfirmasi Kata Sandi Baru</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ulangi kata sandi baru"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              required
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#123B63] hover:bg-[#0F3152] text-white text-xs font-medium disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan & Masuk Workspace'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
