import React, { useEffect, useRef, useState } from 'react';
import {
  Sun,
  Moon,
  Languages,
  Bell,
  LogOut,
  Menu,
  ChevronDown,
  Layers,
  Sparkles,
} from 'lucide-react';
import { AdminTab } from './Sidebar';
import { UserSession } from '../api/client';
import { CopilotModal } from './CopilotModal';

interface HeaderProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  isArabic: boolean;
  onToggleLanguage: () => void;
  onToggleMobileDrawer: () => void;
  session: UserSession;
  onLogout: () => void;
  pendingLeavesCount?: number;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getTabTitle(
  tab: AdminTab,
  isPlatformAdmin: boolean | undefined,
  isArabic: boolean,
): string {
  switch (tab) {
    case 'overview':
      return isArabic ? 'لوحة التحكم' : 'Dashboard';
    case 'attendance':
      return isArabic ? 'الحضور المباشر' : 'Attendance';
    case 'branches':
      return isArabic ? 'الفروع' : 'Branches';
    case 'leaves':
      return isArabic ? 'اعتمادات الإجازات' : 'Leave Approvals';
    case 'employees':
      return isArabic ? 'الموظفون' : 'Employees';
    case 'payroll':
      return isArabic ? 'الرواتب ومدد' : 'Payroll & WPS';
    case 'performance':
      return isArabic ? 'الأداء' : 'Performance';
    case 'workspaces':
      return isPlatformAdmin
        ? isArabic
          ? 'مساحات العمل و SSO'
          : 'Workspaces & SSO'
        : isArabic
          ? 'الشركة والفريق'
          : 'Company & Team';
    case 'platform':
      return isArabic ? 'إدارة المنصة' : 'Platform Tenants';
    case 'logs':
      return isArabic ? 'سجل التدقيق' : 'Audit Logs';
  }
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  isArabic,
  onToggleLanguage,
  onToggleMobileDrawer,
  session,
  onLogout,
  pendingLeavesCount = 0,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const routeTitle = getTabTitle(currentTab, session.user.isPlatformAdmin, isArabic);

  return (
    <header className="sticky top-0 z-30 h-14 bg-surface-card/90 backdrop-blur-md border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3">
      {/* Start: Mobile Drawer Trigger & Clean Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleMobileDrawer}
          aria-label={isArabic ? 'فتح القائمة الجانبية' : 'Open navigation menu'}
          className="md:hidden min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
        >
          <Menu size={18} aria-hidden="true" />
        </button>

        <nav
          aria-label={isArabic ? 'مسار التنقل' : 'Breadcrumb'}
          className="flex items-center gap-2 min-w-0 text-sm"
        >
          {currentTab !== 'overview' ? (
            <>
              <button
                type="button"
                onClick={() => onSelectTab('overview')}
                className="text-ink-muted hover:text-ink-primary transition-colors cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
              >
                {isArabic ? 'لوحة التحكم' : 'Dashboard'}
              </button>
              <span className="text-ink-muted/60 select-none" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-ink-primary truncate">
                {routeTitle}
              </span>
            </>
          ) : (
            <span className="font-semibold text-ink-primary truncate">
              {routeTitle}
            </span>
          )}
        </nav>
      </div>

      {/* End: Quiet Ghost Utility Controls */}
      <div className="flex items-center gap-1 flex-shrink-0">
        {/* AI Copilot */}
        <button
          type="button"
          onClick={() => {
            setNotifOpen(false);
            setProfileOpen(false);
            setCopilotOpen(true);
          }}
          title="Shiftly AI Copilot"
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-brand-600 dark:hover:text-brand-400 hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
        >
          <Sparkles size={15} aria-hidden="true" />
          <span className="hidden sm:inline">{isArabic ? 'المساعد' : 'Copilot'}</span>
        </button>

        {/* Bilingual Toggle */}
        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label={isArabic ? 'Switch to English' : 'التبديل إلى العربية'}
          title="Switch Language / تبديل اللغة"
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
        >
          <Languages size={15} aria-hidden="true" />
          <span>{isArabic ? 'EN' : 'عربي'}</span>
        </button>

        {/* Dark Mode Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
        >
          {isDark ? (
            <Sun size={16} aria-hidden="true" />
          ) : (
            <Moon size={16} aria-hidden="true" />
          )}
        </button>

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              setNotifOpen((prev) => !prev);
              setProfileOpen(false);
            }}
            aria-label={
              pendingLeavesCount > 0
                ? isArabic
                  ? `الإشعارات (${pendingLeavesCount} معلق)`
                  : `Notifications (${pendingLeavesCount} pending)`
                : isArabic
                  ? 'الإشعارات'
                  : 'Notifications'
            }
            aria-expanded={notifOpen}
            aria-haspopup="true"
            title={isArabic ? 'الإشعارات' : 'Notifications'}
            className="relative min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            <Bell size={16} aria-hidden="true" />
            {pendingLeavesCount > 0 && (
              <span
                className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-brand-600 dark:bg-brand-400 ring-2 ring-surface-card"
                aria-hidden="true"
              />
            )}
          </button>

          {notifOpen && (
            <div className="absolute end-0 mt-2 w-72 rounded-xl bg-surface-card border border-line shadow-elevated p-3 z-50 space-y-2">
              <div className="flex items-center justify-between pb-2 border-b border-line">
                <span className="text-xs font-semibold text-ink-primary">
                  {isArabic ? 'الإشعارات' : 'Notifications'}
                </span>
                <span className="text-[11px] font-medium text-ink-muted tabular-nums">
                  {pendingLeavesCount} {isArabic ? 'معلق' : 'pending'}
                </span>
              </div>

              {pendingLeavesCount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    onSelectTab('leaves');
                  }}
                  className="w-full text-start p-2.5 rounded-lg hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
                >
                  <p className="text-xs font-semibold text-ink-primary">
                    {isArabic
                      ? `${pendingLeavesCount} طلب إجازة بانتظار المراجعة`
                      : `${pendingLeavesCount} leave request(s) awaiting approval`}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {isArabic ? 'اضغط لفتح اعتمادات الإجازات' : 'Open Leave Approvals'}
                  </p>
                </button>
              ) : (
                <p className="py-4 text-center text-xs text-ink-muted">
                  {isArabic ? 'لا توجد إشعارات جديدة' : 'All caught up'}
                </p>
              )}
            </div>
          )}
        </div>

        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />

        {/* Profile */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotifOpen(false);
            }}
            aria-label={isArabic ? 'قائمة الحساب' : 'Account menu'}
            aria-expanded={profileOpen}
            aria-haspopup="true"
            title={session.user.name}
            className="inline-flex items-center gap-2 min-h-[34px] ps-1 pe-2 py-1 rounded-lg hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            <div className="w-7 h-7 rounded-full bg-brand-navy text-white dark:bg-brand-500/20 dark:text-brand-400 flex items-center justify-center text-[11px] font-semibold">
              {getInitials(session.user.name)}
            </div>
            <span className="hidden md:inline text-xs font-medium text-ink-primary max-w-[120px] truncate">
              {session.user.name}
            </span>
            <ChevronDown size={13} className="text-ink-muted" aria-hidden="true" />
          </button>

          {profileOpen && (
            <div className="absolute end-0 mt-2 w-60 rounded-xl bg-surface-card border border-line shadow-elevated p-2 z-50 space-y-1">
              <div className="px-2.5 py-2 border-b border-line">
                <p className="text-xs font-semibold text-ink-primary truncate">
                  {session.user.name}
                </p>
                <p className="text-[11px] text-ink-muted truncate mt-0.5">
                  {session.user.email}
                </p>
                <p className="text-[11px] text-ink-secondary mt-1 truncate">
                  {session.user.role}
                  {session.workspace ? ` · ${session.workspace.name}` : ''}
                </p>
              </div>

              {session.workspace && (
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    onSelectTab('workspaces');
                  }}
                  className="w-full min-h-[34px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
                >
                  <Layers size={14} aria-hidden="true" />
                  <span>{isArabic ? 'إدارة مساحة العمل' : 'Manage Workspace'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onLogout();
                }}
                className="w-full min-h-[34px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <LogOut size={14} aria-hidden="true" />
                <span>{isArabic ? 'تسجيل الخروج' : 'Sign Out'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <CopilotModal
        key={session.workspace?.id ?? 'none'}
        workspaceId={session.workspace?.id ?? null}
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        isArabic={isArabic}
        onNavigate={onSelectTab}
      />
    </header>
  );
};
