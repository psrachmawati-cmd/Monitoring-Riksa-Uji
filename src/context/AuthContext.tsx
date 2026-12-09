import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  Contract,
  ContractYear,
  DiagnosticRuleRecord,
  EquipmentType,
  FormDefinition,
  REASON_CODES,
  TestInstrument,
  User,
  UserCompetency,
} from '../../shared/types';
import { apiRequest, registerUnauthorizedHandler, setAuthToken } from '../lib/api';

export interface MetaOptions {
  contract: Contract;
  contractYears: Array<
    Pick<
      ContractYear,
      | 'id'
      | 'year'
      | 'targetEndDate'
      | 'status'
      | 'isActive'
      | 'scheduleBaselineApproved'
      | 'scheduleBaselineApprovedBy'
      | 'scheduleBaselineApprovedAt'
      | 'closedAt'
    >
  >;
  equipmentTypes: EquipmentType[];
  areas: string[];
  bidang: string[];
  inspectors: Array<User & { competencies: UserCompetency[] }>;
  testInstruments: TestInstrument[];
  shutdownWindows: Array<{ id: string; area: string; label: string; startAt: string; endAt: string; status: string }>;
  formDefinitions: FormDefinition[];
  diagRules: DiagnosticRuleRecord[];
  reasonCodes: typeof REASON_CODES;
}

interface AuthContextValue {
  user: User | null;
  meta: MetaOptions | null;
  sessionExpiredNotice: string | null;
  isLoadingAuth: boolean;
  login: (identifier: string, password: string) => Promise<User>;
  register: (payload: { fullName: string; username: string; email: string; password: string }) => Promise<User>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<User>;
  logout: () => Promise<void>;
  clearSessionNotice: () => void;
  refreshMeta: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [meta, setMeta] = useState<MetaOptions | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(false);

  const handleSessionExpired = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setMeta(null);
    setSessionExpiredNotice('Sesi Anda telah berakhir atau tidak valid. Silakan masuk kembali.');
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(handleSessionExpired);
  }, [handleSessionExpired]);

  const refreshMeta = useCallback(async () => {
    const res = await apiRequest<MetaOptions>('/api/meta/options');
    setMeta(res.data);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    setIsLoadingAuth(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.data.token);
      setUser(res.data.user);
      setSessionExpiredNotice(null);
      const metaRes = await apiRequest<MetaOptions>('/api/meta/options');
      setMeta(metaRes.data);
      return res.data.user;
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  const register = useCallback(
    async (payload: { fullName: string; username: string; email: string; password: string }) => {
      setIsLoadingAuth(true);
      try {
        const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setAuthToken(res.data.token);
        setUser(res.data.user);
        setSessionExpiredNotice(null);
        const metaRes = await apiRequest<MetaOptions>('/api/meta/options');
        setMeta(metaRes.data);
        return res.data.user;
      } finally {
        setIsLoadingAuth(false);
      }
    },
    []
  );

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await apiRequest<User>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setUser(res.data);
    const metaRes = await apiRequest<MetaOptions>('/api/meta/options');
    setMeta(metaRes.data);
    return res.data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network failure during logout
    } finally {
      setAuthToken(null);
      setUser(null);
      setMeta(null);
    }
  }, []);

  const clearSessionNotice = useCallback(() => setSessionExpiredNotice(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        meta,
        sessionExpiredNotice,
        isLoadingAuth,
        login,
        register,
        changePassword,
        logout,
        clearSessionNotice,
        refreshMeta,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
