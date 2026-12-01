import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar, AdminTab } from './components/Sidebar';
import { Header } from './components/Header';
import { AdminLoginScreen } from './components/AdminLoginScreen';
import { ChangePasswordScreen } from './components/ChangePasswordScreen';
import { StateNotice } from './components/ui/StateNotice';
import { Button } from './components/ui/Button';
import {
  clearAdminSession,
  getStoredAdminSession,
  PASSWORD_CHANGE_REQUIRED_EVENT,
  SESSION_EXPIRED_EVENT,
} from './api/adminSession';
import {
  ApiError,
  decideLeave,
  deleteBranch,
  downloadWps,
  fetchAdminAttendance,
  fetchAdminAttendanceTrend,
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
import { LOGIN_PATH, pathForTab, tabFromPath } from './router';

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
const PerformanceView = lazy(() =>
  import('./components/PerformanceView').then((m) => ({ default: m.PerformanceView })),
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
  const [passwordChangeRequired, setPasswordChangeRequired] = useState(false);
  const [accessKeySeen, setAccessKeySeen] = useState<string | null>(null);

  // Route-scoped cached slices (loaded lazily only when the active route needs them)
  const [employees, setEmployees] = useState<AdminEmployee[] | null>(null);
  const [branches, setBranches] = useState<AdminBranch[] | null>(null);
  const [leaves, setLeaves] = useState<AdminLeaveItem[] | null>(null);
  const [attendance, setAttendance] = useState<LivePunchLog[] | null>(null);
  const [attendanceTrend, setAttendanceTrend] = useState<LivePunchLog[] | null>(null);
  const [payroll, setPayroll] = useState<PayrollSummary | null>(null);

  const [routeLoading, setRouteLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedPunch, setSelectedPunch] = useState<LivePunchLog | null>(null);

  const workspaceSlug = session?.workspace?.slug;

  const navigateTab = useCallback(
    (tab: AdminTab) => {
      setCurrentTab(tab);
      if (typeof window !== 'undefined') {
        const targetPath = pathForTab(tab, workspaceSlug);
        if (window.location.pathname !== targetPath) {
          window.history.pushState({ tab }, '', targetPath);
        }
      }
    },
    [workspaceSlug],
  );

  // Route access guard, resolved during render — before any view mounts.
  // The 'platform' and 'logs' views are operator-only (audit logs became
  // platform-owner-only on 2026-12-01): when the session changes (sign-in
  // or a restored session) and the restored/requested tab is an
  // operator-only tab for a non-operator, fall back to the dashboard
  // immediately. Adjusting state during render re-renders before anything
  // commits, so the guarded view never renders, its API calls never fire,
  // and no error is shown — the user simply lands on the dashboard as if
  // the route was never requested. A platform admin is untouched.
  const onOperatorOnlyTab = currentTab === 'platform' || currentTab === 'logs';
  const accessKey = session
    ? `${session.user.id}:${session.user.isPlatformAdmin === true}:${onOperatorOnlyTab}`
    : null;
  if (accessKey !== accessKeySeen) {
    setAccessKeySeen(accessKey);
    if (session && onOperatorOnlyTab && session.user.isPlatformAdmin !== true) {
      setCurrentTab('overview');
      if (typeof window !== 'undefined') {
        const targetPath = pathForTab('overview', workspaceSlug);
        if (window.location.pathname !== targetPath) {
          window.history.replaceState({ tab: 'overview' }, '', targetPath);
        }
      }
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!session) {
      const loginCanonical = LOGIN_PATH + window.location.search;
      if (window.location.pathname + window.location.search !== loginCanonical) {
        window.history.replaceState({ tab: 'login' }, '', loginCanonical);
      }
      return;
    }
    // Normalize "/" or "/workspace/login" to "/:slug/dashboard" (or "/:slug/workspaces" when ?invite= is present)
    const hasInvite = Boolean(new URLSearchParams(window.location.search).get('invite'));
    const resolved: AdminTab = hasInvite ? 'workspaces' : tabFromPath(window.location.pathname);
    setCurrentTab(resolved);
    const canonical = pathForTab(resolved, workspaceSlug) + window.location.search;
    if (window.location.pathname + window.location.search !== canonical) {
      window.history.replaceState({ tab: resolved }, '', canonical);
    }
    const onPopState = () => {
      setCurrentTab(tabFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session, workspaceSlug]);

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
    attendanceTrend: false,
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
      attendanceTrend: false,
      payroll: false,
    };
  }, []);

  const loadRouteData = useCallback(
    async (tab: AdminTab, force = false) => {
      if (!session) return;

      const epoch = sessionEpochRef.current;
      const seq = ++routeLoadSeqRef.current;
      setLoadError(null);

      // /logs, /workspaces, /platform and /performance manage their own requests inside their views
      if (tab === 'logs' || tab === 'workspaces' || tab === 'platform' || tab === 'performance') {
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
        if (force || !c.attendanceTrend)
          tasks.push(
            fetchAdminAttendanceTrend().then((v) => {
              if (sessionEpochRef.current !== epoch) return;
              c.attendanceTrend = true;
              setAttendanceTrend(v);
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
        setCurrentTab('overview');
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
  }, [isArabic, resetRouteCache]);

  // Defensive route to the change-password screen: any API response that
  // comes back PASSWORD_CHANGE_REQUIRED (e.g. a session stored before the
  // login response carried the flag) sends the user to the gate screen
  // instead of bouncing them to login.
  useEffect(() => {
    const handlePasswordChangeRequired = () => setPasswordChangeRequired(true);
    window.addEventListener(
      PASSWORD_CHANGE_REQUIRED_EVENT,
      handlePasswordChangeRequired,
    );
    return () =>
      window.removeEventListener(
        PASSWORD_CHANGE_REQUIRED_EVENT,
        handlePasswordChangeRequired,
      );
  }, []);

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
      setCurrentTab('overview');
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

  // Forced password-change gate: the user IS authenticated, but the account
  // still carries a temporary password. Nothing of the main app renders
  // until the password is replaced — the backend enforces the same rule
  // (403 PASSWORD_CHANGE_REQUIRED on every other endpoint).
  if (session.user.mustChangePassword || passwordChangeRequired) {
    return (
      <ChangePasswordScreen
        session={session}
        onPasswordChanged={(newSession) => {
          setPasswordChangeRequired(false);
          setSessionExpiredNotice(null);
          setSession(newSession);
        }}
        onSignOut={handleLogout}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        isArabic={isArabic}
        onToggleLanguage={() => setIsArabic((a) => !a)}
      />
    );
  }

  const isPlatformAdmin = session.user.isPlatformAdmin === true;

  const pendingLeavesCount = leaves
    ? leaves.filter(
        (leave) =>
          leave.status === 'PENDING' ||
          leave.status === 'PENDING_MANAGER' ||
          leave.status === 'PENDING_HR',
      ).length
    : undefined;

  const routeFallback = (
    <div
      className="space-y-5 motion-safe:animate-pulse"
      aria-busy="true"
      aria-label={isArabic ? 'جاري تحميل بيانات القسم' : `Loading ${currentTab} view`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-7 w-48 rounded-lg bg-surface-subtle" />
          <div className="h-4 w-72 max-w-full rounded-lg bg-surface-subtle" />
        </div>
        <div className="h-9 w-32 rounded-xl bg-surface-subtle" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((slot) => (
          <div
            key={slot}
            className="rounded-xl border border-line bg-surface-card p-5 shadow-card space-y-3"
          >
            <div className="h-3.5 w-24 rounded bg-surface-subtle" />
            <div className="h-7 w-20 rounded bg-surface-subtle" />
            <div className="h-3 w-32 rounded bg-surface-subtle" />
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface-card p-5 shadow-card space-y-3">
        <div className="h-5 w-44 rounded bg-surface-subtle" />
        <div className="h-48 w-full rounded-xl bg-surface-subtle/70" />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-canvas text-ink-primary flex">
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
          isCollapsed ? 'md:ms-20' : 'md:ms-64'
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
            <StateNotice
              tone="error"
              className="mb-4"
              action={
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => void loadRouteData(currentTab, true)}
                >
                  {isArabic ? 'إعادة المحاولة' : 'Retry'}
                </Button>
              }
            >
              {loadError}
            </StateNotice>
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
                  attendanceTrend={attendanceTrend ?? []}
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

            {currentTab === 'platform' && isPlatformAdmin && (
              <PlatformWorkspacesView isArabic={isArabic} session={session} />
            )}

            {currentTab === 'performance' && (
              <PerformanceView isArabic={isArabic} session={session} />
            )}

            {currentTab === 'logs' && isPlatformAdmin && (
              <AuditLogsView isArabic={isArabic} />
            )}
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
