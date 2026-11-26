import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar, AdminTab } from './components/Sidebar';
import { Header } from './components/Header';
import { AdminLoginScreen } from './components/AdminLoginScreen';
import {
  clearAdminSession,
  getStoredAdminSession,
  SESSION_EXPIRED_EVENT,
} from './api/adminSession';
import {
  ApiError,
  decideLeave,
  deleteBranch,
  downloadWps,
  fetchAdminAttendance,
  fetchAdminBranches,
  fetchAdminEmployees,
  fetchAdminLeaves,
  fetchAdminPayrollSummary,
  PayrollSummary,
  saveBranch,
  UserSession,
} from './api/client';
import {
  AdminBranch,
  AdminEmployee,
  AdminLeaveItem,
  LivePunchLog,
} from './data/mockAdminData';
import { pathForTab, tabFromPath } from './router';

const THEME_STORAGE_KEY = 'macqhr:admin:theme';
const LANG_STORAGE_KEY = 'macqhr:admin:lang';

const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView })),
);
const AttendanceView = lazy(() =>
  import('./components/AttendanceView').then((m) => ({ default: m.AttendanceView })),
);
const BranchesView = lazy(() =>
  import('./components/BranchesView').then((m) => ({ default: m.BranchesView })),
);
const LeavesView = lazy(() =>
  import('./components/LeavesView').then((m) => ({ default: m.LeavesView })),
);
const EmployeesView = lazy(() =>
  import('./components/EmployeesView').then((m) => ({ default: m.EmployeesView })),
);
const PayrollView = lazy(() =>
  import('./components/PayrollView').then((m) => ({ default: m.PayrollView })),
);
const AuditLogsView = lazy(() =>
  import('./components/AuditLogsView').then((m) => ({ default: m.AuditLogsView })),
);
const WorkspacesView = lazy(() =>
  import('./components/WorkspacesView').then((m) => ({ default: m.WorkspacesView })),
);
const PlatformWorkspacesView = lazy(() =>
  import('./components/PlatformWorkspacesView').then((m) => ({
    default: m.PlatformWorkspacesView,
  })),
);

export const App: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<AdminTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    if (new URLSearchParams(window.location.search).get('invite')) return 'workspaces';
    return tabFromPath(window.location.pathname);
  });
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [isArabic, setIsArabic] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(LANG_STORAGE_KEY) === 'ar';
    } catch {
      return false;
    }
  });
  const [session, setSession] = useState<UserSession | null>(() => getStoredAdminSession());
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);

  // Route-scoped cached slices (loaded lazily only when the active route needs them)
  const [employees, setEmployees] = useState<AdminEmployee[] | null>(null);
  const [branches, setBranches] = useState<AdminBranch[] | null>(null);
  const [leaves, setLeaves] = useState<AdminLeaveItem[] | null>(null);
  const [attendance, setAttendance] = useState<LivePunchLog[] | null>(null);
  const [payroll, setPayroll] = useState<PayrollSummary | null>(null);

  const [routeLoading, setRouteLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedPunch, setSelectedPunch] = useState<LivePunchLog | null>(null);

  const navigateTab = useCallback((tab: AdminTab) => {
    setCurrentTab(tab);
    if (typeof window !== 'undefined') {
      const targetPath = pathForTab(tab);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Normalize "/" to "/overview" (or "/workspaces" when ?invite= is present) on initial mount
    const hasInvite = Boolean(new URLSearchParams(window.location.search).get('invite'));
    const resolved: AdminTab = hasInvite ? 'workspaces' : tabFromPath(window.location.pathname);
    const canonical = pathForTab(resolved) + window.location.search;
    if (window.location.pathname + window.location.search !== canonical) {
      window.history.replaceState({ tab: resolved }, '', canonical);
    }
    const onPopState = () => {
      setCurrentTab(tabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.body.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    document.documentElement.setAttribute('dir', isArabic ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', isArabic ? 'ar' : 'en');
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, isArabic ? 'ar' : 'en');
    } catch {
      // ignore storage errors
    }
  }, [isArabic]);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileDrawerOpen]);

  const cacheRef = useRef({
    employees: false,
    branches: false,
    leaves: false,
    attendance: false,
    payroll: false,
  });
  const sessionEpochRef = useRef(0);
  const routeLoadSeqRef = useRef(0);

  const resetRouteCache = useCallback(() => {
    sessionEpochRef.current += 1;
    routeLoadSeqRef.current += 1;
    setRouteLoading(false);
    cacheRef.current = {
      employees: false,
      branches: false,
      leaves: false,
      attendance: false,
      payroll: false,
    };
  }, []);

  const loadRouteData = useCallback(
    async (tab: AdminTab, force = false) => {
      if (!session) return;

      const epoch = sessionEpochRef.current;
      const seq = ++routeLoadSeqRef.current;
      setLoadError(null);

      // /logs, /workspaces, and /platform manage their own requests inside their views
      if (tab === 'logs' || tab === 'workspaces' || tab === 'platform') {
        setRouteLoading(false);
        return;
      }

      const tasks: Promise<void>[] = [];
      const c = cacheRef.current;

      if (tab === 'overview') {
        if (force || !c.employees)
          tasks.push(
            fetchAdminEmployees().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.employees = true;
              setEmployees(v);
            }),
          );
        if (force || !c.branches)
          tasks.push(
            fetchAdminBranches().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.branches = true;
              setBranches(v);
            }),
          );
        if (force || !c.leaves)
          tasks.push(
            fetchAdminLeaves().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.leaves = true;
              setLeaves(v);
            }),
          );
        if (force || !c.attendance)
          tasks.push(
            fetchAdminAttendance().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.attendance = true;
              setAttendance(v);
            }),
          );
        if (force || !c.payroll)
          tasks.push(
            fetchAdminPayrollSummary().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.payroll = true;
              setPayroll(v);
            }),
          );
      } else if (tab === 'attendance') {
        if (force || !c.attendance)
          tasks.push(
            fetchAdminAttendance().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.attendance = true;
              setAttendance(v);
            }),
          );
      } else if (tab === 'branches') {
        if (force || !c.branches)
          tasks.push(
            fetchAdminBranches().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.branches = true;
              setBranches(v);
            }),
          );
      } else if (tab === 'leaves') {
        if (force || !c.leaves)
          tasks.push(
            fetchAdminLeaves().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.leaves = true;
              setLeaves(v);
            }),
          );
      } else if (tab === 'employees') {
        if (force || !c.branches)
          tasks.push(
            fetchAdminBranches().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.branches = true;
              setBranches(v);
            }),
          );
        if (force || !c.employees)
          tasks.push(
            fetchAdminEmployees().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.employees = true;
              setEmployees(v);
            }),
          );
      } else if (tab === 'payroll') {
        if (force || !c.employees)
          tasks.push(
            fetchAdminEmployees().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.employees = true;
              setEmployees(v);
            }),
          );
        if (force || !c.payroll)
          tasks.push(
            fetchAdminPayrollSummary().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.payroll = true;
              setPayroll(v);
            }),
          );
      }

      if (tasks.length === 0) {
        setRouteLoading(false);
        return;
      }

      setRouteLoading(true);
      try {
        await Promise.all(tasks);
      } catch (error) {
        if (sessionEpochRef.current !== epoch || routeLoadSeqRef.current !== seq) return;
        setLoadError(
          error instanceof ApiError
            ? error.message
            : 'Unable to load administration data for this route.',
        );
      } finally {
        if (sessionEpochRef.current === epoch && routeLoadSeqRef.current === seq) {
          setRouteLoading(false);
        }
      }
    },
    [session],
  );

  useEffect(() => {
    void loadRouteData(currentTab, false);
  }, [currentTab, loadRouteData]);

  useEffect(() => {
    const handleSessionExpired = () => {
      resetRouteCache();
      setLoadError(null);
      setSession(null);
      setEmployees(null);
      setBranches(null);
      setLeaves(null);
      setAttendance(null);
      setPayroll(null);
      setSelectedPunch(null);
      if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).get('invite')) {
        navigateTab('overview');
      }
      setSessionExpiredNotice(
        isArabic
          ? 'انتهت صلاحية جلسة العمل الخاصة بك. يرجى إعادة تسجيل الدخول للمتابعة.'
          : 'Your administrative session has expired. Please sign in again to continue.',
      );
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () =>
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, [isArabic, navigateTab, resetRouteCache]);

  const handleLogout = () => {
    clearAdminSession();
    resetRouteCache();
    setLoadError(null);
    setSessionExpiredNotice(null);
    setSession(null);
    setEmployees(null);
    setBranches(null);
    setLeaves(null);
    setAttendance(null);
    setPayroll(null);
    setSelectedPunch(null);
    if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).get('invite')) {
      navigateTab('overview');
    }
  };

  const handleExportWps = async (month?: string) => {
    const epoch = sessionEpochRef.current;
    try {
      await downloadWps(month);
    } catch (error) {
      if (sessionEpochRef.current !== epoch) return;
      setLoadError(
        error instanceof ApiError ? error.message : 'Unable to download the WPS file.',
      );
    }
  };

  if (!session) {
    return (
      <AdminLoginScreen
        onAuthenticated={(newSession) => {
          setSessionExpiredNotice(null);
          setSession(newSession);
        }}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        isArabic={isArabic}
        onToggleLanguage={() => setIsArabic((a) => !a)}
        sessionExpiredNotice={sessionExpiredNotice}
      />
    );
  }

  const pendingLeavesCount = leaves
    ? leaves.filter((leave) => leave.status === 'PENDING').length
    : undefined;

  const routeFallback = (
    <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-8 text-center shadow-sm">
      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
        {isArabic ? 'جاري تحميل بيانات القسم...' : `Loading /${currentTab} view…`}
      </p>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-macq-surfaceDark text-slate-900 dark:text-slate-100 flex">
      <div className="hidden md:block">
        <Sidebar
          currentTab={currentTab}
          onSelectTab={navigateTab}
          isCollapsed={isCollapsed}
          onToggleCollapse={() => setIsCollapsed(!isCollapsed)}
          session={session}
          isArabic={isArabic}
          onLogout={handleLogout}
          pendingLeavesCount={pendingLeavesCount}
        />
      </div>

      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-black/70 backdrop-blur-sm flex"
          role="dialog"
          aria-modal="true"
          aria-label={isArabic ? 'قائمة التنقل' : 'Navigation menu'}
        >
          <Sidebar
            currentTab={currentTab}
            onSelectTab={(tab) => {
              navigateTab(tab);
              setIsMobileDrawerOpen(false);
            }}
            isCollapsed={false}
            onToggleCollapse={() => {}}
            session={session}
            isArabic={isArabic}
            onLogout={handleLogout}
            isMobile
            onCloseMobile={() => setIsMobileDrawerOpen(false)}
            pendingLeavesCount={pendingLeavesCount}
          />
          <div
            className="flex-1"
            onClick={() => setIsMobileDrawerOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${
          isArabic
            ? isCollapsed
              ? 'md:mr-20'
              : 'md:mr-64'
            : isCollapsed
              ? 'md:ml-20'
              : 'md:ml-64'
        }`}
      >
        <Header
          currentTab={currentTab}
          onSelectTab={navigateTab}
          isDark={isDark}
          onToggleTheme={() => setIsDark(!isDark)}
          isArabic={isArabic}
          onToggleLanguage={() => setIsArabic(!isArabic)}
          onToggleMobileDrawer={() => setIsMobileDrawerOpen(true)}
          session={session}
          onLogout={handleLogout}
          pendingLeavesCount={pendingLeavesCount}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {loadError && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <span>{loadError}</span>
              <button
                onClick={() => void loadRouteData(currentTab, true)}
                className="ml-3 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                {isArabic ? 'إعادة المحاولة' : 'Retry'}
              </button>
            </div>
          )}

          <Suspense fallback={routeFallback}>
            {currentTab === 'overview' &&
              (employees && branches && leaves && attendance && payroll ? (
                <OverviewView
                  onNavigate={navigateTab}
                  onSelectPunch={(punch) => {
                    setSelectedPunch(punch);
                    navigateTab('attendance');
                  }}
                  onExportWps={() => void handleExportWps()}
                  isArabic={isArabic}
                  employees={employees}
                  branches={branches}
                  leaves={leaves}
                  attendance={attendance}
                  payroll={payroll}
                />
              ) : (
                routeFallback
              ))}

            {currentTab === 'attendance' &&
              (attendance ? (
                <AttendanceView
                  selectedPunch={selectedPunch}
                  onCloseInspection={() => setSelectedPunch(null)}
                  onSelectPunch={setSelectedPunch}
                  isArabic={isArabic}
                  attendance={attendance}
                />
              ) : (
                routeFallback
              ))}

            {currentTab === 'branches' &&
              (branches ? (
                <BranchesView
                  isArabic={isArabic}
                  branches={branches}
                  onSave={async (branch, id) => {
                    const epoch = sessionEpochRef.current;
                    await saveBranch(branch, id);
                    if (sessionEpochRef.current !== epoch) return;
                    const updatedBranches = await fetchAdminBranches();
                    if (sessionEpochRef.current !== epoch) return;
                    setBranches(updatedBranches);
                  }}
                  onDelete={async (id) => {
                    const epoch = sessionEpochRef.current;
                    await deleteBranch(id);
                    if (sessionEpochRef.current !== epoch) return;
                    const [updatedBranches, updatedEmployees] = await Promise.all([
                      fetchAdminBranches(),
                      employees ? fetchAdminEmployees() : Promise.resolve(null),
                    ]);
                    if (sessionEpochRef.current !== epoch) return;
                    setBranches(updatedBranches);
                    if (updatedEmployees) setEmployees(updatedEmployees);
                  }}
                />
              ) : (
                routeFallback
              ))}

            {currentTab === 'leaves' &&
              (leaves ? (
                <LeavesView
                  isArabic={isArabic}
                  requests={leaves}
                  onDecision={async (id, decision, comments, isHrOverride) => {
                    const epoch = sessionEpochRef.current;
                    await decideLeave(id, decision, comments, isHrOverride);
                    if (sessionEpochRef.current !== epoch) return;
                    const updatedLeaves = await fetchAdminLeaves();
                    if (sessionEpochRef.current !== epoch) return;
                    setLeaves(updatedLeaves);
                  }}
                />
              ) : (
                routeFallback
              ))}

            {currentTab === 'employees' && (
              <EmployeesView
                isArabic={isArabic}
                branches={branches ?? []}
                managers={(employees ?? []).filter((employee) => employee.role === 'MANAGER')}
                onChanged={async () => {
                  const epoch = sessionEpochRef.current;
                  const [updatedEmployees, updatedPayroll] = await Promise.all([
                    fetchAdminEmployees(),
                    payroll ? fetchAdminPayrollSummary() : Promise.resolve(null),
                  ]);
                  if (sessionEpochRef.current !== epoch) return;
                  setEmployees(updatedEmployees);
                  if (updatedPayroll) setPayroll(updatedPayroll);
                }}
              />
            )}

            {currentTab === 'payroll' &&
              (employees && payroll ? (
                <PayrollView
                  onExportWps={(month) => void handleExportWps(month)}
                  isArabic={isArabic}
                  employees={employees}
                  payroll={payroll}
                />
              ) : (
                routeFallback
              ))}

            {currentTab === 'workspaces' && (
              <WorkspacesView
                isArabic={isArabic}
                session={session}
                onSessionChanged={(nextSession) => {
                  resetRouteCache();
                  setLoadError(null);
                  setSession(nextSession);
                  setEmployees(null);
                  setBranches(null);
                  setLeaves(null);
                  setAttendance(null);
                  setPayroll(null);
                  setSelectedPunch(null);
                }}
              />
            )}

            {currentTab === 'platform' && (
              <PlatformWorkspacesView isArabic={isArabic} session={session} />
            )}

            {currentTab === 'logs' && <AuditLogsView isArabic={isArabic} />}
          </Suspense>
          {routeLoading && currentTab !== 'logs' && (
            <span className="sr-only">Loading route data</span>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;

