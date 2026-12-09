/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { Role } from '../shared/types';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { useGlobalFilters } from './hooks/useGlobalFilters';
import { getDefaultRouteForRole } from './lib/format';
import { AppShell } from './components/ui/AppShell';
import { EmptyState } from './components/ui/States';
import { ForceChangePasswordView, LoginPage } from './pages/LoginPage';
import { ExecutiveDashboardPage } from './pages/ExecutiveDashboardPage';
import { PipelinePage } from './pages/PipelinePage';
import { CycleDetailPage } from './pages/CycleDetailPage';
import { SchedulingPage } from './pages/SchedulingPage';
import { DocumentManagementPage } from './pages/DocumentManagementPage';
import { DiagnosticDashboardPage } from './pages/DiagnosticDashboardPage';
import { GoogleSheetsDatabasePage } from './pages/GoogleSheetsDatabasePage';
import { BrevetReminderPage } from './pages/BrevetReminderPage';
import {
  EquipmentPage,
  FindingsPage,
  ReportsPage,
  TasksPage,
  YoYComparisonPage,
} from './pages/SupportingPages';
import {
  AuditLogPage,
  ContractSettingsPage,
  ContractYearsPage,
  UsersPage,
} from './pages/AdminPages';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Sertifikasi K3 Cab Padang',
  '/pipeline': 'Pipeline Riksa Uji',
  '/scheduling': 'Scheduling & SKP',
  '/documents': 'Document Management & Inbox',
  '/diagnostics': 'Diagnostic & Bottleneck',
  '/tasks': 'My Tasks & QR',
  '/google-sheets': 'Database (Google)',
  '/brevet-reminders': 'Reminder Masa Berlaku Brevet',
  '/equipment': 'Equipment & Multi-Year Cycle',
  '/findings': 'Findings Tracker',
  '/yoy': 'Perbandingan YoY (2024–2026)',
  '/reports': 'Reports & Paket Handover',
  '/users': 'Users & Roles',
  '/contract-years': 'Siklus Tahun Kontrak',
  '/settings': 'Contract Settings & 32 Rules',
  '/audit': 'Audit Log',
};

function getBreadcrumb(pathname: string): string {
  if (pathname.startsWith('/cycles/')) {
    return 'Pipeline / Detail Inspection Cycle';
  }
  return ROUTE_TITLES[pathname] || 'Dashboard Monitoring';
}

function canViewRoute(role: Role, pathname: string): boolean {
  if (pathname === '/scheduling' && role === 'KLIEN') return false;
  if (pathname === '/tasks' && role === 'KLIEN') return false;
  if (pathname === '/google-sheets' && role === 'KLIEN') return false;
  if (pathname === '/brevet-reminders' && role === 'KLIEN') return false;
  if (pathname === '/findings' && role === 'KLIEN') return false;
  if (
    pathname === '/reports' &&
    role !== 'ADMIN' &&
    role !== 'PM' &&
    role !== 'KOORDINATOR' &&
    role !== 'DOC_CONTROLLER' &&
    role !== 'KLIEN'
  ) {
    return false;
  }
  if (
    (pathname === '/users' || pathname === '/contract-years' || pathname === '/settings' || pathname === '/audit') &&
    role !== 'ADMIN' &&
    role !== 'PM'
  ) {
    return false;
  }
  return true;
}

function AppRouter() {
  const { user } = useAuth();
  const { filters, updateFilters, resetFilters } = useGlobalFilters();
  const [pathname, setPathname] = useState<string>(() => {
    const p = window.location.pathname || '/';
    return p === '/' ? '/dashboard' : p;
  });

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname || '/';
      setPathname(p === '/' ? '/dashboard' : p);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((target: string) => {
    const [rawPath, rawSearch] = target.split('?');
    const nextPath = rawPath === '/' ? '/dashboard' : rawPath || '/dashboard';
    const currentSearch = window.location.search;
    const nextSearch = rawSearch !== undefined ? (rawSearch ? `?${rawSearch}` : '') : currentSearch;
    const fullUrl = `${nextPath}${nextSearch}`;
    if (`${window.location.pathname}${window.location.search}` !== fullUrl) {
      window.history.pushState(null, '', fullUrl);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (rawSearch !== undefined) {
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, []);

  if (!user) {
    return (
      <LoginPage
        onSuccess={(role) => {
          navigate(getDefaultRouteForRole(role as Role));
        }}
      />
    );
  }

  if (user.mustChangePassword) {
    return (
      <ForceChangePasswordView
        onCompleted={(role) => {
          navigate(getDefaultRouteForRole(role as Role));
        }}
      />
    );
  }

  const normalizedPath = pathname === '/' ? '/dashboard' : pathname;

  if (!canViewRoute(user.role, normalizedPath)) {
    return (
      <AppShell
        currentPath={normalizedPath}
        onNavigate={navigate}
        activeYear={filters.year}
        onChangeYear={(year) => updateFilters({ year })}
        breadcrumb={getBreadcrumb(normalizedPath)}
      >
        <EmptyState
          title="Akses Halaman Terbatas"
          description="Peran akun Anda tidak memiliki hak akses untuk membuka modul ini."
          actionLabel="Kembali ke Beranda Peran"
          onAction={() => navigate(getDefaultRouteForRole(user.role))}
        />
      </AppShell>
    );
  }

  let pageContent: React.ReactNode = null;

  if (normalizedPath === '/dashboard') {
    pageContent = (
      <ExecutiveDashboardPage
        filters={filters}
        onUpdateFilters={updateFilters}
        onResetFilters={resetFilters}
        onNavigate={navigate}
      />
    );
  } else if (normalizedPath === '/pipeline') {
    pageContent = (
      <PipelinePage
        filters={filters}
        onUpdateFilters={updateFilters}
        onResetFilters={resetFilters}
        onNavigate={navigate}
      />
    );
  } else if (normalizedPath.startsWith('/cycles/')) {
    const cycleId = normalizedPath.replace('/cycles/', '').split('/')[0];
    pageContent = <CycleDetailPage cycleId={cycleId} onNavigate={navigate} />;
  } else if (normalizedPath === '/scheduling') {
    pageContent = <SchedulingPage filters={filters} onNavigate={navigate} />;
  } else if (normalizedPath === '/documents') {
    pageContent = <DocumentManagementPage filters={filters} onNavigate={navigate} />;
  } else if (normalizedPath === '/diagnostics') {
    pageContent = (
      <DiagnosticDashboardPage
        filters={filters}
        onUpdateFilters={updateFilters}
        onResetFilters={resetFilters}
        onNavigate={navigate}
      />
    );
  } else if (normalizedPath === '/tasks') {
    pageContent = <TasksPage onNavigate={navigate} />;
  } else if (normalizedPath === '/google-sheets') {
    pageContent = <GoogleSheetsDatabasePage filters={filters} />;
  } else if (normalizedPath === '/brevet-reminders') {
    pageContent = <BrevetReminderPage filters={filters} onNavigate={navigate} />;
  } else if (normalizedPath === '/equipment') {
    pageContent = <EquipmentPage filters={filters} onNavigate={navigate} />;
  } else if (normalizedPath === '/findings') {
    pageContent = <FindingsPage filters={filters} onNavigate={navigate} />;
  } else if (normalizedPath === '/yoy') {
    pageContent = <YoYComparisonPage onNavigate={navigate} />;
  } else if (normalizedPath === '/reports') {
    pageContent = <ReportsPage filters={filters} />;
  } else if (normalizedPath === '/users') {
    pageContent = <UsersPage />;
  } else if (normalizedPath === '/contract-years') {
    pageContent = <ContractYearsPage />;
  } else if (normalizedPath === '/settings') {
    pageContent = <ContractSettingsPage />;
  } else if (normalizedPath === '/audit') {
    pageContent = <AuditLogPage />;
  } else {
    pageContent = (
      <EmptyState
        title="Halaman Tidak Ditemukan"
        description="Rute yang diminta tidak tersedia di aplikasi."
        actionLabel="Kembali ke Beranda"
        onAction={() => navigate(getDefaultRouteForRole(user.role))}
      />
    );
  }

  return (
    <AppShell
      currentPath={normalizedPath}
      onNavigate={navigate}
      activeYear={filters.year}
      onChangeYear={(year) => updateFilters({ year })}
      breadcrumb={getBreadcrumb(normalizedPath)}
    >
      {pageContent}
    </AppShell>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ToastProvider>
  );
}
