import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Kanban,
  CalendarDays,
  FileText,
  Activity,
  CheckSquare,
  Database,
  FileSpreadsheet,
  Users,
  History,
  Menu,
  ChevronLeft,
  ChevronRight,
  Bell,
  LogOut,
  Award,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../lib/api';
import { formatWibDateTime, getRoleLabel } from '../../lib/format';
import { NotificationRecord, Role } from '../../../shared/types';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Workspace' | 'Data' | 'Reporting' | 'Administration';
  allowedRoles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  {
    path: '/dashboard',
    label: 'Executive Dashboard',
    icon: LayoutDashboard,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER', 'KLIEN'],
  },
  {
    path: '/pipeline',
    label: 'Pipeline',
    icon: Kanban,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER', 'KLIEN'],
  },
  {
    path: '/scheduling',
    label: 'Scheduling',
    icon: CalendarDays,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER'],
  },
  {
    path: '/documents',
    label: 'Document Management',
    icon: FileText,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER', 'KLIEN'],
  },
  {
    path: '/diagnostics',
    label: 'Diagnostic Dashboard',
    icon: Activity,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER', 'KLIEN'],
  },
  {
    path: '/tasks',
    label: 'My Tasks',
    icon: CheckSquare,
    group: 'Workspace',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER'],
  },
  {
    path: '/google-sheets',
    label: 'Database (Google)',
    icon: Database,
    group: 'Data',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER'],
  },
  {
    path: '/brevet-reminders',
    label: 'Reminder Brevet',
    icon: Award,
    group: 'Data',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'INSPEKTOR', 'QAQC', 'DOC_CONTROLLER'],
  },
  {
    path: '/reports',
    label: 'Reports & Ekspor',
    icon: FileSpreadsheet,
    group: 'Reporting',
    allowedRoles: ['ADMIN', 'PM', 'KOORDINATOR', 'DOC_CONTROLLER', 'KLIEN'],
  },
  {
    path: '/users',
    label: 'Users & Roles',
    icon: Users,
    group: 'Administration',
    allowedRoles: ['ADMIN', 'PM'],
  },
  {
    path: '/audit',
    label: 'Audit Log',
    icon: History,
    group: 'Administration',
    allowedRoles: ['ADMIN', 'PM'],
  },
];

export function AppShell({
  currentPath,
  onNavigate,
  activeYear,
  onChangeYear,
  breadcrumb,
  children,
}: {
  currentPath: string;
  onNavigate: (path: string) => void;
  activeYear: number;
  onChangeYear: (y: number) => void;
  breadcrumb: string;
  children: React.ReactNode;
}) {
  const { user, meta, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    apiRequest<NotificationRecord[]>('/api/notifications')
      .then((res) => setNotifications(res.data))
      .catch(() => {});
  }, [user, currentPath]);

  if (!user) return null;

  const visibleItems = NAV_ITEMS.filter((item) => item.allowedRoles.includes(user.role));
  const groups: NavItem['group'][] = ['Workspace', 'Data', 'Reporting', 'Administration'];
  const unreadCount = notifications.filter((n) => !n.readAt).length;
  const activeCyMeta = meta?.contractYears.find((c) => c.year === activeYear);

  const markRead = async (n: NotificationRecord) => {
    if (!n.readAt) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'PUT' }).catch(() => {});
      setNotifications((prev) =>
        prev.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x))
      );
    }
    setNotifOpen(false);
    if (n.cycleId) {
      onNavigate(`/cycles/${n.cycleId}`);
    }
  };

  const renderNavContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-[#123B63] text-white">
      <div className="h-16 px-3.5 flex items-center justify-between bg-white border-b border-r border-slate-200 text-slate-900 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/sucofindo-logo.png"
            alt="SUCOFINDO"
            className={`${collapsed && !isMobile ? 'h-7' : 'h-8'} w-auto object-contain shrink-0`}
          />
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <span className="font-display font-semibold text-xs tracking-tight text-[#123B63] block truncate">
                Sertifikasi K3
              </span>
              <span className="text-[10px] text-slate-500 block truncate">Cab. Padang · Riksa Uji</span>
            </div>
          )}
        </div>
        {!isMobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1 rounded hover:bg-slate-100 text-slate-500"
            aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-5" aria-label="Navigasi utama">
        {groups.map((grp) => {
          const items = visibleItems.filter((i) => i.group === grp);
          if (items.length === 0) return null;
          return (
            <div key={grp}>
              {(!collapsed || isMobile) && (
                <p className="px-2.5 mb-1.5 text-[11px] font-medium text-white/55 tracking-wide">
                  {grp}
                </p>
              )}
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    currentPath === item.path ||
                    (item.path === '/pipeline' && currentPath.startsWith('/cycles/'));
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        onNavigate(item.path);
                        setMobileOpen(false);
                      }}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#2F80C0] text-white'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 shrink-0">
        {(!collapsed || isMobile) && (
          <div className="text-[11px] text-white/60 leading-relaxed">
            <p className="font-medium text-white/85 truncate">{user.fullName}</p>
            <p className="truncate">{getRoleLabel(user.role)}</p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F8FA]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[240px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 h-full">{renderNavContent(true)}</div>
          <div className="flex-1 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
              <span className="hidden sm:inline font-medium text-[#123B63] whitespace-nowrap">
                PT Semen Padang
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-medium text-slate-900 truncate">{breadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5">
              <label htmlFor="topbar-year" className="text-xs text-slate-500 whitespace-nowrap">
                Tahun:
              </label>
              <select
                id="topbar-year"
                value={activeYear}
                onChange={(e) => onChangeYear(Number(e.target.value))}
                className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-[#123B63] focus:outline-none focus:border-[#2F80C0]"
              >
                {(meta?.contractYears || [{ year: 2024 }, { year: 2025 }, { year: 2026 }]).map((cy) => (
                  <option key={cy.year} value={cy.year}>
                    {cy.year}
                  </option>
                ))}
              </select>
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((p) => !p)}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
                aria-label="Notifikasi"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#B42318] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg z-40 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">Notifikasi</span>
                      <span className="text-[11px] text-slate-500">{unreadCount} belum dibaca</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">Tidak ada notifikasi.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => markRead(n)}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                              !n.readAt ? 'bg-[#2F80C0]/5' : ''
                            }`}
                          >
                            <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                            <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                            <p className="text-[11px] text-slate-400 mt-1">{formatWibDateTime(n.createdAt)}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            <div className="flex items-center gap-2.5">
              <div className="hidden md:block text-right">
                <p className="text-xs font-semibold text-slate-900 leading-tight">{user.fullName}</p>
                <p className="text-[11px] text-slate-500 leading-tight">{user.role}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
                title="Keluar"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Keluar</span>
              </button>
            </div>
          </div>
        </header>

        {(activeCyMeta?.status === 'CLOSED' || user.role === 'KLIEN') && (
          <div className="bg-white border-b border-slate-200 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            {activeCyMeta?.status === 'CLOSED' ? (
              <span className="inline-flex items-center gap-1 text-[#911B12] font-semibold">
                <Lock className="w-3 h-3" aria-hidden="true" />
                Tutup Buku (Read-Only)
              </span>
            ) : (
              <span />
            )}
            {user.role === 'KLIEN' && (
              <span className="font-medium text-[#176B87]">Mode Baca Saja (Klien Unit SHE — Dokumen FINAL & Diserahkan)</span>
            )}
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>

        {/* Lightweight Footer */}
        <footer className="border-t border-slate-200 bg-white px-6 py-3 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>Sertifikasi K3 Cab Padang</span>
        </footer>
      </div>
    </div>
  );
}
