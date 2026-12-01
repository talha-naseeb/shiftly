import React from 'react';
import {
  LayoutDashboard,
  Radio,
  Building2,
  CalendarCheck2,
  Users,
  Coins,
  Target,
  ShieldAlert,
  ShieldCheck,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  X,
  type LucideIcon,
} from 'lucide-react';
import { UserSession } from '../api/client';
import { ShiftlyLogo } from './ShiftlyLogo';
import { cn } from './ui/cn';

export type AdminTab =
  | 'overview'
  | 'attendance'
  | 'branches'
  | 'leaves'
  | 'employees'
  | 'payroll'
  | 'performance'
  | 'workspaces'
  | 'platform'
  | 'logs';

interface SidebarProps {
  currentTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  session: UserSession;
  isArabic: boolean;
  onLogout: () => void;
  isMobile?: boolean;
  onCloseMobile?: () => void;
  pendingLeavesCount?: number;
}

interface NavItem {
  id: AdminTab;
  labelEn: string;
  labelAr: string;
  icon: LucideIcon;
  count?: number;
}

interface NavGroup {
  id: string;
  titleEn: string;
  titleAr: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  isCollapsed,
  onToggleCollapse,
  session,
  isArabic,
  onLogout,
  isMobile = false,
  onCloseMobile,
  pendingLeavesCount,
}) => {
  const navGroups: NavGroup[] = [
    {
      id: 'core',
      titleEn: 'Operations',
      titleAr: 'العمليات',
      items: [
        {
          id: 'overview',
          labelEn: 'Dashboard',
          labelAr: 'لوحة التحكم',
          icon: LayoutDashboard,
        },
        {
          id: 'attendance',
          labelEn: 'Attendance',
          labelAr: 'الحضور المباشر',
          icon: Radio,
        },
        {
          id: 'branches',
          labelEn: 'Branches',
          labelAr: 'الفروع',
          icon: Building2,
        },
        {
          id: 'leaves',
          labelEn: 'Leave Approvals',
          labelAr: 'اعتمادات الإجازات',
          icon: CalendarCheck2,
          count:
            typeof pendingLeavesCount === 'number' && pendingLeavesCount > 0
              ? pendingLeavesCount
              : undefined,
        },
        {
          id: 'employees',
          labelEn: 'Employees',
          labelAr: 'الموظفون',
          icon: Users,
        },
      ],
    },
    {
      id: 'governance',
      titleEn: 'Governance',
      titleAr: 'الحوكمة',
      items: [
        {
          id: 'payroll',
          labelEn: 'Payroll & WPS',
          labelAr: 'الرواتب ومدد',
          icon: Coins,
        },
        {
          id: 'performance',
          labelEn: 'Performance',
          labelAr: 'الأداء',
          icon: Target,
        },
        {
          id: 'workspaces',
          labelEn: session.user.isPlatformAdmin ? 'Workspaces & SSO' : 'Company & Team',
          labelAr: session.user.isPlatformAdmin
            ? 'مساحات العمل و SSO'
            : 'الشركة والفريق',
          icon: Layers,
        },
        ...(session.user.isPlatformAdmin
          ? [
              {
                id: 'platform' as const,
                labelEn: 'Platform Tenants',
                labelAr: 'إدارة المنصة',
                icon: ShieldCheck,
              },
            ]
          : []),
        // Audit logs are platform-owner-only (product decision,
        // 2026-12-01): clients never see this item — the route guard in
        // App.tsx and the backend PlatformAdminGuard enforce the same rule.
        ...(session.user.isPlatformAdmin
          ? [
              {
                id: 'logs' as const,
                labelEn: 'Audit Logs',
                labelAr: 'سجل التدقيق',
                icon: ShieldAlert,
              },
            ]
          : []),
      ],
    },
  ];

  const collapsed = isMobile ? false : isCollapsed;

  return (
    <aside
      aria-label={isArabic ? 'التنقل الرئيسي' : 'Primary navigation'}
      className={cn(
        // Theme 2: the sidebar is a deep-emerald surface in both themes.
        isMobile
          ? 'w-72 max-w-[85vw] h-full flex flex-col bg-brand-navy text-emerald-50 shadow-elevated'
          : 'fixed top-0 bottom-0 start-0 z-40 flex flex-col bg-brand-navy text-emerald-50 border-e border-emerald-900 transition-all duration-200',
        !isMobile && (collapsed ? 'w-20' : 'w-64'),
      )}
    >
      {/* Brand Header — logo only. The collapse toggle moved to a full-width
          row at the very bottom of the sidebar: in the collapsed rail this
          header previously had to fit the badge AND the toggle button into
          w-20 with px-4 padding, which squeezed and spilled the logo.
          Collapsed now shows just the badge, centred in a fixed-height,
          overflow-hidden slot; expanded shows the full lockup. */}
      <div
        className={cn(
          'h-14 flex items-center border-b border-white/10',
          collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-4',
        )}
      >
        <div className="h-14 min-w-0 flex items-center justify-center overflow-hidden">
          <ShiftlyLogo size="md" surface="dark" showWordmark={!collapsed} />
        </div>

        {isMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={isArabic ? 'إغلاق القائمة' : 'Close menu'}
            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-emerald-100/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Quiet Workspace Context Row */}
      {!collapsed && session.workspace && (
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => onSelectTab('workspaces')}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-start hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            title={isArabic ? 'إدارة مساحة العمل' : 'Manage workspace'}
          >
            <span className="text-xs font-semibold text-emerald-50 truncate">
              {session.workspace.name}
            </span>
            <span className="text-[11px] font-medium text-emerald-100/60 shrink-0">
              {session.workspace.planCode}
            </span>
          </button>
        </div>
      )}

      {/* Grouped Navigation Items */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        {navGroups.map((group, groupIndex) => (
          <div key={group.id} className="space-y-0.5">
            {!collapsed ? (
              <p className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-emerald-100/50">
                {isArabic ? group.titleAr : group.titleEn}
              </p>
            ) : (
              groupIndex > 0 && (
                <div className="mx-3 my-2 border-t border-white/10" aria-hidden="true" />
              )
            )}

            {group.items.map((item) => {
              const isActive = currentTab === item.id;
              const Icon = item.icon;
              const label = isArabic ? item.labelAr : item.labelEn;
              const hasCollapsedCount = collapsed && typeof item.count === 'number' && item.count > 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={
                    collapsed
                      ? hasCollapsedCount
                        ? `${label} (${item.count})`
                        : label
                      : undefined
                  }
                  title={
                    collapsed
                      ? hasCollapsedCount
                        ? `${label} (${item.count})`
                        : label
                      : undefined
                  }
                  className={cn(
                    'w-full min-h-[38px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors duration-150 group relative cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300',
                    isActive
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-emerald-100/70 font-medium hover:text-white hover:bg-white/5',
                    collapsed && 'justify-center px-0',
                  )}
                >
                  {isActive && (
                    <span
                      className="absolute start-0 top-2 bottom-2 w-[2px] rounded-full bg-gold"
                      aria-hidden="true"
                    />
                  )}

                  <Icon
                    size={17}
                    aria-hidden="true"
                    className={cn(
                      'flex-shrink-0 transition-colors',
                      isActive
                        ? 'text-emerald-300'
                        : 'text-emerald-100/50 group-hover:text-white',
                    )}
                  />

                  {!collapsed && (
                    <span className="truncate flex-1 text-start">{label}</span>
                  )}

                  {!collapsed && typeof item.count === 'number' && item.count > 0 && (
                    <span
                      className="text-[11px] font-semibold text-emerald-100/60 tabular-nums"
                      aria-label={
                        isArabic ? `${item.count} بانتظار الاعتماد` : `${item.count} pending`
                      }
                    >
                      {item.count}
                    </span>
                  )}

                  {hasCollapsedCount && (
                    <span
                      className="absolute top-2 end-2.5 w-1.5 h-1.5 rounded-full bg-gold"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Quiet Sign-Out Footer */}
      <div className="p-3 border-t border-white/10">
        <button
          type="button"
          onClick={onLogout}
          aria-label={isArabic ? 'تسجيل الخروج' : 'Sign out'}
          title={isArabic ? 'تسجيل الخروج' : 'Sign out'}
          className={cn(
            'w-full min-h-[36px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-emerald-100/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300',
            collapsed && 'justify-center px-0',
          )}
        >
          <LogOut size={16} aria-hidden="true" className="flex-shrink-0" />
          {!collapsed && <span>{isArabic ? 'تسجيل الخروج' : 'Sign out'}</span>}
        </button>
      </div>

      {/* Collapse / Expand — full-width row at the very bottom (desktop only;
          the mobile drawer keeps its header close button instead). Visible
          and clickable in both states. */}
      {!isMobile && (
        <div className="border-t border-white/10">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className={cn(
              'w-full min-h-[44px] flex items-center gap-2.5 px-[22px] py-2.5 text-[13px] font-medium text-emerald-100/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} className="rtl:rotate-180 flex-shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftClose size={16} className="rtl:rotate-180 flex-shrink-0" aria-hidden="true" />
            )}
            {!collapsed && <span>{isArabic ? 'طي القائمة' : 'Collapse'}</span>}
          </button>
        </div>
      )}
    </aside>
  );
};
