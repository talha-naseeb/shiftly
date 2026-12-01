import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminEmployee } from '../data/mockAdminData';
import type { UserSession } from '../api/adminSession';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mockGetStoredAdminSession = vi.fn<() => UserSession | null>();
const mockClearAdminSession = vi.fn();

const mockLoginAdmin = vi.fn();
const mockFetchAdminEmployees = vi.fn();
const mockFetchAdminBranches = vi.fn();
const mockFetchAdminLeaves = vi.fn();
const mockFetchAdminAttendance = vi.fn();
const mockFetchAdminPayrollSummary = vi.fn();
const mockFetchPayrollRuns = vi.fn();
const mockPreparePayrollRunApi = vi.fn();
const mockReviewPayrollRunApi = vi.fn();
const mockLockPayrollRunApi = vi.fn();
const mockFetchIntegrationConfigs = vi.fn();
const mockFetchAdminClaims = vi.fn();
const mockFetchAdminDocuments = vi.fn();
const mockFetchFailedOutboxJobs = vi.fn();
const mockFetchOutboxQueueStats = vi.fn();
const mockFetchAttendanceExceptions = vi.fn();
const mockFetchPendingRemoteRequests = vi.fn();
const mockFetchAuditLogs = vi.fn();
const mockFetchHttpRequestLogs = vi.fn();

const mockFetchEmployees = vi.fn();
const mockResetEmployeePassword = vi.fn();
const mockGetEmployeeChecklist = vi.fn();
const mockAddChecklistTask = vi.fn();
const mockToggleChecklistTask = vi.fn();
const mockAuditPayrollAnomalies = vi.fn();
const mockListShifts = vi.fn();
const mockAssignShift = vi.fn();
const mockAskCopilot = vi.fn();

const mockFetchMyWorkspaces = vi.fn();
const mockFetchCurrentWorkspace = vi.fn();
const mockFetchWorkspaceMembers = vi.fn();
const mockFetchWorkspaceInvites = vi.fn();
const mockCreateWorkspaceInvite = vi.fn();
const mockFetchWorkspaceSso = vi.fn();
const mockSwitchAdminWorkspace = vi.fn();
const mockFetchPlatformWorkspaces = vi.fn();

vi.mock('../api/adminSession', async () => {
  const actual = await vi.importActual<typeof import('../api/adminSession')>('../api/adminSession');
  return {
    ...actual,
    getStoredAdminSession: () => mockGetStoredAdminSession(),
    clearAdminSession: () => mockClearAdminSession(),
  };
});

vi.mock('../api/client', async () => {
  const actual = await vi.importActual<typeof import('../api/client')>('../api/client');
  return {
    ...actual,
    loginAdmin: (...args: unknown[]) => mockLoginAdmin(...args),
    fetchAdminEmployees: (...args: unknown[]) => mockFetchAdminEmployees(...args),
    fetchAdminBranches: (...args: unknown[]) => mockFetchAdminBranches(...args),
    fetchAdminLeaves: (...args: unknown[]) => mockFetchAdminLeaves(...args),
    fetchAdminAttendance: (...args: unknown[]) => mockFetchAdminAttendance(...args),
    fetchAdminPayrollSummary: (...args: unknown[]) => mockFetchAdminPayrollSummary(...args),
    fetchPayrollRuns: (...args: unknown[]) => mockFetchPayrollRuns(...args),
    preparePayrollRunApi: (...args: unknown[]) => mockPreparePayrollRunApi(...args),
    reviewPayrollRunApi: (...args: unknown[]) => mockReviewPayrollRunApi(...args),
    lockPayrollRunApi: (...args: unknown[]) => mockLockPayrollRunApi(...args),
    fetchIntegrationConfigs: (...args: unknown[]) => mockFetchIntegrationConfigs(...args),
    fetchAdminClaims: (...args: unknown[]) => mockFetchAdminClaims(...args),
    fetchAdminDocuments: (...args: unknown[]) => mockFetchAdminDocuments(...args),
    fetchFailedOutboxJobs: (...args: unknown[]) => mockFetchFailedOutboxJobs(...args),
    fetchOutboxQueueStats: (...args: unknown[]) => mockFetchOutboxQueueStats(...args),
    fetchAttendanceExceptions: (...args: unknown[]) => mockFetchAttendanceExceptions(...args),
    fetchPendingRemoteRequests: (...args: unknown[]) => mockFetchPendingRemoteRequests(...args),
    fetchAuditLogs: (...args: unknown[]) => mockFetchAuditLogs(...args),
    fetchHttpRequestLogs: (...args: unknown[]) => mockFetchHttpRequestLogs(...args),
  };
});

vi.mock('../api/employeesApi', async () => {
  const actual = await vi.importActual<typeof import('../api/employeesApi')>('../api/employeesApi');
  return {
    ...actual,
    fetchEmployees: (...args: unknown[]) => mockFetchEmployees(...args),
    resetEmployeePassword: (...args: unknown[]) => mockResetEmployeePassword(...args),
  };
});

vi.mock('../api/workspacesApi', async () => {
  const actual = await vi.importActual<typeof import('../api/workspacesApi')>('../api/workspacesApi');
  return {
    ...actual,
    fetchMyWorkspaces: (...args: unknown[]) => mockFetchMyWorkspaces(...args),
    fetchCurrentWorkspace: (...args: unknown[]) => mockFetchCurrentWorkspace(...args),
    fetchWorkspaceMembers: (...args: unknown[]) => mockFetchWorkspaceMembers(...args),
    fetchWorkspaceInvites: (...args: unknown[]) => mockFetchWorkspaceInvites(...args),
    createWorkspaceInvite: (...args: unknown[]) => mockCreateWorkspaceInvite(...args),
    fetchWorkspaceSso: (...args: unknown[]) => mockFetchWorkspaceSso(...args),
    switchAdminWorkspace: (...args: unknown[]) => mockSwitchAdminWorkspace(...args),
    fetchPlatformWorkspaces: (...args: unknown[]) => mockFetchPlatformWorkspaces(...args),
  };
});

vi.mock('../api/copilotApi', async () => {
  const actual = await vi.importActual<typeof import('../api/copilotApi')>('../api/copilotApi');
  return {
    ...actual,
    getEmployeeChecklist: (...args: unknown[]) => mockGetEmployeeChecklist(...args),
    addChecklistTask: (...args: unknown[]) => mockAddChecklistTask(...args),
    toggleChecklistTask: (...args: unknown[]) => mockToggleChecklistTask(...args),
    auditPayrollAnomalies: (...args: unknown[]) => mockAuditPayrollAnomalies(...args),
    listShifts: (...args: unknown[]) => mockListShifts(...args),
    assignShift: (...args: unknown[]) => mockAssignShift(...args),
    askCopilot: (...args: unknown[]) => mockAskCopilot(...args),
  };
});

import { App } from '../App';
import { apiClient } from '../api/client';
import { SESSION_EXPIRED_EVENT } from '../api/adminSession';
import { EmployeesView } from '../components/EmployeesView';
import { PayrollView } from '../components/PayrollView';
import { AttendanceView } from '../components/AttendanceView';
import { WorkspacesView } from '../components/WorkspacesView';
import { PlatformWorkspacesView } from '../components/PlatformWorkspacesView';
import { Header } from '../components/Header';
import { CopilotModal } from '../components/CopilotModal';
import { AuditLogsView } from '../components/AuditLogsView';

function makeEmployee(id: string, name: string, employeeId: string): AdminEmployee {
  return {
    id,
    employeeId,
    name,
    email: `${id}@macqhr.sa`,
    phone: '+966500000001',
    jobTitle: 'Engineer',
    role: 'EMPLOYEE',
    department: 'Engineering',
    branchId: 'br-1',
    branchName: 'Riyadh HQ',
    isSaudi: true,
    nationalOrIqamaId: '1010101010',
    basicSalarySar: 8000,
    housingAllowanceSar: 2000,
    transportAllowanceSar: 800,
    gosiEmployeeDeductionSar: 975,
    gosiEmployerContributionSar: 1175,
    netSalarySar: 9825,
    status: 'ACTIVE',
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Web Admin UI state guards', () => {
  let container: HTMLDivElement;
  let root: Root | null;

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/dashboard');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    mockGetStoredAdminSession.mockReturnValue(null);
    mockFetchIntegrationConfigs.mockResolvedValue({ configs: [], outboxSummary: [] });
    mockFetchAdminClaims.mockResolvedValue([]);
    mockFetchAdminDocuments.mockResolvedValue([]);
    mockFetchFailedOutboxJobs.mockResolvedValue([]);
    mockFetchOutboxQueueStats.mockResolvedValue(null);
    mockFetchAttendanceExceptions.mockResolvedValue([]);
    mockFetchPendingRemoteRequests.mockResolvedValue([]);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it('ignores stale App loadRouteData responses after logout and new login', async () => {
    const empA1 = makeEmployee('emp-a1', 'Stale Tenant A Employee 1', 'EMP-A1');
    const empA2 = makeEmployee('emp-a2', 'Stale Tenant A Employee 2', 'EMP-A2');
    const empB = makeEmployee('emp-b', 'Fresh Tenant B Employee', 'EMP-B1');

    const userASession: UserSession = {
      token: 'tok-a',
      user: {
        id: 'user-a',
        employeeId: 'EMP-A0',
        firstName: 'User',
        lastName: 'A',
        name: 'User A',
        email: 'a@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Operator',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Tenant A',
        slug: 'tenant-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };
    const userBSession: UserSession = {
      token: 'tok-b',
      user: {
        id: 'user-b',
        employeeId: 'EMP-B0',
        firstName: 'User',
        lastName: 'B',
        name: 'User B',
        email: 'b@macqhr.sa',
        role: 'HR_ADMIN',
        department: 'HR',
        jobTitle: 'HR Admin',
        canAccessWebAdmin: true,
        isPlatformAdmin: false,
      },
      workspace: {
        id: 'ws-b',
        type: 'BUSINESS',
        name: 'Tenant B',
        slug: 'tenant-b',
        planCode: 'BUSINESS_STARTER',
      },
      membership: { id: 'mem-b', role: 'HR_ADMIN', sessionVersion: 1 },
    };

    const userAEmpDeferred = deferred<AdminEmployee[]>();
    mockGetStoredAdminSession.mockReturnValue(userASession);
    mockLoginAdmin.mockResolvedValue(userBSession);

    let empCall = 0;
    mockFetchAdminEmployees.mockImplementation(() => {
      empCall += 1;
      return empCall === 1 ? userAEmpDeferred.promise : Promise.resolve([empB]);
    });
    mockFetchAdminBranches.mockResolvedValue([
      {
        id: 'br-1',
        name: 'Riyadh HQ',
        nameAr: 'الرياض',
        code: 'RUH-HQ',
        city: 'Riyadh',
        address: 'Digital City',
        latitude: 24.71,
        longitude: 46.67,
        geofenceRadiusMeters: 150,
        activeEmployeesCount: 1,
        todayPunchesCount: 0,
        wifiBssids: [],
        bleBeacons: [],
      },
    ]);
    mockFetchAdminLeaves.mockResolvedValue([]);
    mockFetchAdminAttendance.mockResolvedValue([]);
    mockFetchAdminPayrollSummary.mockResolvedValue({
      currency: 'SAR',
      totalEmployees: 1,
      totals: {
        totalBasicSar: 8000,
        totalHousingSar: 2000,
        totalTransportSar: 800,
        totalGrossSar: 10800,
        totalGosiEmployeeSar: 975,
        totalGosiEmployerSar: 1175,
        totalNetDisbursedSar: 9825,
      },
    });

    await act(async () => {
      root!.render(React.createElement(App));
      await Promise.resolve();
    });

    // Logout while User A's fetchAdminEmployees is still pending
    const signOutBtn = Array.from(container.querySelectorAll('button')).find(
      (b) =>
        b.textContent?.toLowerCase().includes('sign out') ||
        b.getAttribute('aria-label')?.toLowerCase().includes('sign out'),
    );
    expect(signOutBtn).toBeTruthy();

    await act(async () => {
      signOutBtn!.click();
      await Promise.resolve();
    });

    // Sign in as User B in the same App instance
    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    const passInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      setInputValue(emailInput, 'b@macqhr.sa');
      setInputValue(passInput, 'Password123!');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.dynamicImportSettled();
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });

    // Overview rendered User B's single employee (not 2)
    expect(container.textContent).toContain('Tenant B');
    expect(container.textContent).toContain('Total Workforce');

    // Now resolve User A's slow in-flight fetchAdminEmployees with 2 employees;
    // epoch guard must drop it so User B's employees count remains 1 (not 2).
    await act(async () => {
      userAEmpDeferred.resolve([empA1, empA2]);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Verify Overview workforce KPI shows 1, not 2 from User A's stale array
    const kpiCard = Array.from(container.querySelectorAll('div')).find(
      (d) =>
        d.textContent?.includes('Total Workforce') &&
        d.textContent?.includes('Active Staff'),
    );
    expect(kpiCard?.textContent).toContain('1');
    expect(kpiCard?.textContent).not.toContain('2Active Staff');
  });

  it('clears EmployeesView checklist modal state and ignores superseded checklist fetches', async () => {
    const empA = makeEmployee('emp-a', 'Alice A', 'EMP-001');
    const empB = makeEmployee('emp-b', 'Bob B', 'EMP-002');

    mockFetchEmployees.mockResolvedValue({
      items: [
        {
          id: empA.id,
          employeeId: empA.employeeId,
          firstName: 'Alice',
          lastName: 'A',
          email: empA.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101010',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
        {
          id: empB.id,
          employeeId: empB.employeeId,
          firstName: 'Bob',
          lastName: 'B',
          email: empB.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101011',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
    });

    const aliceTasksDeferred = deferred<Array<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>>();
    const bobTasksDeferred = deferred<Array<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>>();

    mockGetEmployeeChecklist.mockImplementation((id: string) =>
      id === 'emp-a' ? aliceTasksDeferred.promise : bobTasksDeferred.promise,
    );

    await act(async () => {
      root!.render(
        React.createElement(EmployeesView, {
          isArabic: false,
          branches: [],
          managers: [],
          onChanged: async () => {},
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const actionMenuBtns = Array.from(
      container.querySelectorAll('button[title="Actions"]'),
    ) as HTMLButtonElement[];
    expect(actionMenuBtns).toHaveLength(2);

    // Open Alice's checklist via row actions dropdown and resolve it
    await act(async () => {
      actionMenuBtns[0].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
      aliceTasksDeferred.resolve([
        { id: 'task-alice-1', title: 'Alice Secret Task', flow: 'ONBOARDING', status: 'PENDING', category: 'HR' },
      ]);
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Alice Secret Task');

    // Close Alice's modal, then open Bob's modal while Bob's fetch is pending
    const closeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });

    await act(async () => {
      actionMenuBtns[1].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
    });

    // Must NOT leak Alice's task while Bob is loading or if Bob rejects
    expect(container.textContent).toContain('Bob B — Checklist');
    expect(container.textContent).not.toContain('Alice Secret Task');

    await act(async () => {
      bobTasksDeferred.reject(new Error('Network 500'));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Network 500');
    expect(container.textContent).not.toContain('Alice Secret Task');
    expect(mockToggleChecklistTask).not.toHaveBeenCalled();

    // Now test rapid switch: open Alice (pending), close, open Bob (resolved), then Alice's slow response arrives
    const aliceSlow = deferred<Array<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>>();
    const bobFast = deferred<Array<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>>();
    mockGetEmployeeChecklist.mockImplementation((id: string) =>
      id === 'emp-a' ? aliceSlow.promise : bobFast.promise,
    );

    const closeBtn2 = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn2.click();
      actionMenuBtns[0].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
    });
    const closeBtn3 = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn3.click();
      actionMenuBtns[1].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
      bobFast.resolve([
        { id: 'task-bob-1', title: 'Bob Own Task', flow: 'ONBOARDING', status: 'PENDING', category: 'HR' },
      ]);
      await Promise.resolve();
    });

    await act(async () => {
      aliceSlow.resolve([
        { id: 'task-alice-late', title: 'Late Alice Task', flow: 'ONBOARDING', status: 'PENDING', category: 'HR' },
      ]);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Bob Own Task');
    expect(container.textContent).not.toContain('Late Alice Task');
  });

  it('protects PayrollView against mount race, stale anomalyReport, and empty period', async () => {
    const mountRunsDeferred = deferred<unknown[]>();
    let runsCall = 0;
    const preparedRun = {
      id: 'run-2027-05',
      period: '2027-05',
      status: 'PREPARED' as const,
      totals: {
        totalBasicSar: 8000,
        totalHousingSar: 2000,
        totalTransportSar: 800,
        totalGrossSar: 10800,
        totalGosiEmployeeSar: 975,
        totalGosiEmployerSar: 1175,
        totalNetDisbursedSar: 9825,
      },
      payslips: [],
    };
    mockFetchPayrollRuns.mockImplementation(() => {
      runsCall += 1;
      return runsCall === 1 ? mountRunsDeferred.promise : Promise.resolve([preparedRun]);
    });
    mockPreparePayrollRunApi.mockResolvedValue(preparedRun);
    mockAuditPayrollAnomalies.mockResolvedValue({
      runId: 'run-2027-05',
      period: '2027-05',
      anomalyCount: 0,
      anomalies: [],
    });

    await act(async () => {
      root!.render(
        React.createElement(PayrollView, {
          onExportWps: () => {},
          isArabic: false,
          employees: [makeEmployee('emp-1', 'Sultan', 'EMP-001')],
          payroll: {
            currency: 'SAR',
            totalEmployees: 1,
            totals: {
              totalBasicSar: 8000,
              totalHousingSar: 2000,
              totalTransportSar: 800,
              totalGrossSar: 10800,
              totalGosiEmployeeSar: 975,
              totalGosiEmployerSar: 1175,
              totalNetDisbursedSar: 9825,
            },
          },
        }),
      );
      await Promise.resolve();
    });

    const periodInput = container.querySelector('input[aria-label="Payroll Period"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });

    const findBtn = (label: string) =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;

    // Empty period disables 1. Prepare Run
    await act(async () => {
      setInputValue(periodInput, '');
    });
    expect(findBtn('1. Prepare Run').disabled).toBe(true);

    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });
    expect(findBtn('1. Prepare Run').disabled).toBe(false);

    // Click 1. Prepare Run while initial mount fetchPayrollRuns is still pending
    await act(async () => {
      findBtn('1. Prepare Run').click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Now resolve the slow initial mount fetchPayrollRuns with []
    await act(async () => {
      mountRunsDeferred.resolve([]);
      await Promise.resolve();
    });

    // activeRun must NOT be clobbered
    expect(findBtn('2. Review').disabled).toBe(false);
    expect(findBtn('Run Anomaly Audit').disabled).toBe(false);
    expect(findBtn('3. Lock Period').disabled).toBe(true);

    // Run anomaly audit, then switch period -> anomalyReport clears
    await act(async () => {
      findBtn('Run Anomaly Audit').click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('No anomalies detected — safe to lock.');

    await act(async () => {
      setInputValue(periodInput, '2027-06');
    });
    expect(container.textContent).not.toContain('No anomalies detected — safe to lock.');
  });

  it('auto-selects first shift and retries employees when clicking AttendanceView Shifts tab', async () => {
    let shiftCall = 0;
    let empCall = 0;
    mockListShifts.mockImplementation(() => {
      shiftCall += 1;
      if (shiftCall === 1) return Promise.resolve([]);
      return Promise.resolve([
        { id: 'sh-1', name: 'Morning', startTime: '09:00', endTime: '17:00', graceMinutes: 15, overtimeThresholdMinutes: 30, isDefault: true },
      ]);
    });
    mockFetchEmployees.mockImplementation(() => {
      empCall += 1;
      if (empCall === 1) return Promise.resolve({ items: [], total: 0, page: 1, pageSize: 100 });
      return Promise.resolve({
        items: [{ id: 'emp-1', employeeId: 'EMP-001', firstName: 'Sultan', lastName: 'Otaibi' }],
        total: 1,
        page: 1,
        pageSize: 100,
      });
    });

    await act(async () => {
      root!.render(
        React.createElement(AttendanceView, {
          selectedPunch: null,
          onCloseInspection: () => {},
          onSelectPunch: () => {},
          isArabic: false,
          attendance: [],
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const shiftsTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Shifts'),
    ) as HTMLButtonElement;
    await act(async () => {
      shiftsTabBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const empSelect = container.querySelector('select[aria-label="Select employee"]') as HTMLSelectElement;
    const shiftSelect = container.querySelector('select[aria-label="Select shift"]') as HTMLSelectElement;
    const assignBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Assign Shift'),
    ) as HTMLButtonElement;

    expect(empSelect.value).toBe('emp-1');
    expect(shiftSelect.value).toBe('sh-1');
    expect(assignBtn.disabled).toBe(false);
  });

  it('EmployeesView resets addingChecklistTask on close/open while protecting new modal from stale addChecklistTask settlement', async () => {
    const empA = makeEmployee('emp-a', 'Alice A', 'EMP-001');
    const empB = makeEmployee('emp-b', 'Bob B', 'EMP-002');
    mockFetchEmployees.mockResolvedValue({
      items: [
        {
          id: empA.id,
          employeeId: empA.employeeId,
          firstName: 'Alice',
          lastName: 'A',
          email: empA.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101010',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
        {
          id: empB.id,
          employeeId: empB.employeeId,
          firstName: 'Bob',
          lastName: 'B',
          email: empB.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101011',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
    });

    mockGetEmployeeChecklist.mockResolvedValue([]);
    const aliceAddDeferred = deferred<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>();
    const bobAddDeferred = deferred<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>();
    mockAddChecklistTask.mockImplementation((empId: string) =>
      empId === 'emp-a' ? aliceAddDeferred.promise : bobAddDeferred.promise,
    );

    await act(async () => {
      root!.render(
        React.createElement(EmployeesView, {
          isArabic: false,
          branches: [],
          managers: [],
          onChanged: async () => {},
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const actionMenuBtns = Array.from(
      container.querySelectorAll('button[title="Actions"]'),
    ) as HTMLButtonElement[];

    // 1) Open Alice, submit task (pending), click Close, then open Bob -> + Add Task must NOT be stuck disabled
    await act(async () => {
      actionMenuBtns[0].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
      await Promise.resolve();
    });

    const aliceInput = container.querySelector('input[placeholder="New task title..."]') as HTMLInputElement;
    const aliceForm = aliceInput.closest('form') as HTMLFormElement;
    await act(async () => {
      setInputValue(aliceInput, 'Inflight Alice Task');
    });
    await act(async () => {
      aliceForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    const addBtnWhileAlicePending = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Task'),
    ) as HTMLButtonElement;
    expect(addBtnWhileAlicePending.disabled).toBe(true);

    const closeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });

    // Open Bob while Alice's addChecklistTask is still pending, then start Bob's own addChecklistTask
    await act(async () => {
      actionMenuBtns[1].click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
      await Promise.resolve();
    });

    const bobInput = container.querySelector('input[placeholder="New task title..."]') as HTMLInputElement;
    await act(async () => {
      setInputValue(bobInput, 'Valid Bob Task');
    });

    const bobAddBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Task'),
    ) as HTMLButtonElement;
    expect(bobAddBtn.disabled).toBe(false);

    // Start Bob's addChecklistTask, then resolve Alice's stale addChecklistTask -> Bob's button MUST stay disabled until Bob's settles
    const bobForm = bobInput.closest('form') as HTMLFormElement;
    await act(async () => {
      bobForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(bobAddBtn.disabled).toBe(true);

    await act(async () => {
      aliceAddDeferred.resolve({
        id: 't-alice',
        title: 'Inflight Alice Task',
        flow: 'ONBOARDING',
        status: 'PENDING',
        category: 'HR',
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(bobAddBtn.disabled).toBe(true);
    expect(container.textContent).not.toContain('Inflight Alice Task');

    // Now resolve Bob's own task -> Bob's task renders and button unlocks
    await act(async () => {
      bobAddDeferred.resolve({
        id: 't-bob',
        title: 'Valid Bob Task',
        flow: 'ONBOARDING',
        status: 'PENDING',
        category: 'HR',
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Valid Bob Task');
    expect(bobAddBtn.disabled).toBe(true); // input cleared to '' so length < 2
    await act(async () => {
      setInputValue(bobInput, 'Another Bob Task');
    });
    expect(bobAddBtn.disabled).toBe(false);
  });

  it('AttendanceView protects Shifts dropdowns and loadingExtras against slow mount loadExtras resolution', async () => {
    const mountExDeferred = deferred<never[]>();
    const mountReqDeferred = deferred<never[]>();
    const mountShiftDeferred = deferred<Array<{ id: string; name: string; startTime: string; endTime: string; graceMinutes: number; overtimeThresholdMinutes: number }>>();
    const mountEmpDeferred = deferred<{ items: Array<{ id: string; employeeId: string; firstName: string; lastName: string }>; total: number; page: number; pageSize: number }>();

    mockFetchAttendanceExceptions.mockReturnValue(mountExDeferred.promise);
    mockFetchPendingRemoteRequests.mockReturnValue(mountReqDeferred.promise);

    let shiftCall = 0;
    mockListShifts.mockImplementation(() => {
      shiftCall += 1;
      if (shiftCall === 1) return mountShiftDeferred.promise;
      return Promise.resolve([
        { id: 'sh-1', name: 'Morning', startTime: '09:00', endTime: '17:00', graceMinutes: 15, overtimeThresholdMinutes: 30, isDefault: true },
      ]);
    });

    let empCall = 0;
    mockFetchEmployees.mockImplementation(() => {
      empCall += 1;
      if (empCall === 1) return mountEmpDeferred.promise;
      return Promise.resolve({
        items: [{ id: 'emp-1', employeeId: 'EMP-001', firstName: 'Sultan', lastName: 'Otaibi' }],
        total: 1,
        page: 1,
        pageSize: 100,
      });
    });

    await act(async () => {
      root!.render(
        React.createElement(AttendanceView, {
          selectedPunch: null,
          onCloseInspection: () => {},
          onSelectPunch: () => {},
          isArabic: false,
          attendance: [],
        }),
      );
      await Promise.resolve();
    });

    // Click Shifts tab while mount loadExtras is still pending, and let Shifts tab calls resolve fast
    const shiftsTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Shifts'),
    ) as HTMLButtonElement;
    await act(async () => {
      shiftsTabBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Now resolve slow mount loadExtras with empty shifts/employees and empty exceptions/requests
    await act(async () => {
      mountExDeferred.resolve([]);
      mountReqDeferred.resolve([]);
      mountShiftDeferred.resolve([]);
      mountEmpDeferred.resolve({ items: [], total: 0, page: 1, pageSize: 100 });
      await Promise.resolve();
      await Promise.resolve();
    });

    const empSelect = container.querySelector('select[aria-label="Select employee"]') as HTMLSelectElement;
    const shiftSelect = container.querySelector('select[aria-label="Select shift"]') as HTMLSelectElement;
    const assignBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Assign Shift'),
    ) as HTMLButtonElement;

    expect(empSelect.value).toBe('emp-1');
    expect(shiftSelect.value).toBe('sh-1');
    expect(assignBtn.disabled).toBe(false);

    // Switch to Exceptions Review tab and confirm loadingExtras did NOT stick true
    const exceptionsTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Exceptions Review'),
    ) as HTMLButtonElement;
    await act(async () => {
      exceptionsTabBtn.click();
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain('Loading exceptions...');
  });

  it('App isolates stale route rejections on fast tab switches (uncached & cached) while keeping background slice caching', async () => {
    const adminSession: UserSession = {
      token: 'tok-admin',
      user: {
        id: 'user-admin',
        employeeId: 'EMP-0',
        firstName: 'Admin',
        lastName: 'User',
        name: 'Admin User',
        email: 'admin@macqhr.sa',
        role: 'HR_ADMIN',
        department: 'HR',
        jobTitle: 'HR Admin',
        canAccessWebAdmin: true,
        isPlatformAdmin: false,
      },
      workspace: {
        id: 'ws-1',
        type: 'BUSINESS',
        name: 'Tenant One',
        slug: 'tenant-one',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-1', role: 'OWNER', sessionVersion: 1 },
    };

    mockGetStoredAdminSession.mockReturnValue(adminSession);

    const emp1 = makeEmployee('emp-1', 'Background Cached Employee', 'EMP-001');
    const overviewEmpDeferred = deferred<AdminEmployee[]>();
    const overviewPayrollDeferred1 = deferred<never>();
    const overviewPayrollDeferred2 = deferred<never>();

    let payrollCall = 0;
    mockFetchAdminPayrollSummary.mockImplementation(() => {
      payrollCall += 1;
      if (payrollCall === 1) return overviewPayrollDeferred1.promise;
      if (payrollCall === 2) return overviewPayrollDeferred2.promise;
      return Promise.resolve({
        currency: 'SAR',
        totalEmployees: 1,
        totals: {
          totalBasicSar: 8000,
          totalHousingSar: 2000,
          totalTransportSar: 800,
          totalGrossSar: 10800,
          totalGosiEmployeeSar: 975,
          totalGosiEmployerSar: 1175,
          totalNetDisbursedSar: 9825,
        },
      });
    });

    mockFetchAdminEmployees.mockImplementation(() => overviewEmpDeferred.promise);
    mockFetchAdminBranches.mockResolvedValue([
      {
        id: 'br-1',
        name: 'Riyadh HQ',
        nameAr: 'الرياض',
        code: 'RUH-HQ',
        city: 'Riyadh',
        address: 'Digital City',
        latitude: 24.71,
        longitude: 46.67,
        geofenceRadiusMeters: 150,
        activeEmployeesCount: 1,
        todayPunchesCount: 0,
        wifiBssids: [],
        bleBeacons: [],
      },
    ]);
    mockFetchAdminLeaves.mockResolvedValue([]);
    mockFetchAdminAttendance.mockResolvedValue([]);

    // 1) Mount on /overview with pending employees & payroll
    await act(async () => {
      root!.render(React.createElement(App));
      await Promise.resolve();
    });

    // Switch to uncached /attendance (attendance resolves fast)
    const attendanceTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Attendance'),
    ) as HTMLButtonElement;
    await act(async () => {
      attendanceTabBtn.click();
      await vi.dynamicImportSettled();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Reject abandoned /overview payroll fetch -> must NOT leak loadError or clear routeLoading prematurely
    await act(async () => {
      overviewPayrollDeferred1.reject(new Error('Overview 500 failure'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('Overview 500 failure');
    expect(container.textContent).not.toContain('Unable to load administration data for this route.');
    expect(container.textContent).not.toContain('Loading route data');

    // Background /overview employees slice resolves while on /attendance -> still caches!
    await act(async () => {
      overviewEmpDeferred.resolve([emp1]);
      await Promise.resolve();
    });

    // 2) Switch back to /overview (employees is cached -> only payrollCall === 2 is triggered and stays pending)
    const overviewTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Dashboard'),
    ) as HTMLButtonElement;
    await act(async () => {
      overviewTabBtn.click();
      await Promise.resolve();
    });
    expect(mockFetchAdminEmployees).toHaveBeenCalledTimes(1); // background cache worked!
    expect(container.textContent).toContain('Loading route data');

    // Switch to now-CACHED /attendance (tasks.length === 0) -> routeLoading MUST clear immediately, and rejecting payrollCall === 2 must NOT leak loadError
    await act(async () => {
      attendanceTabBtn.click();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('Loading route data');

    await act(async () => {
      overviewPayrollDeferred2.reject(new Error('Second Overview 500 failure'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('Second Overview 500 failure');
    expect(container.textContent).not.toContain('Unable to load administration data for this route.');
    expect(container.textContent).not.toContain('Loading route data');
  });

  it('PayrollView drops stale anomaly audit results and rejections on period switch without sticking busyAction', async () => {
    const preparedRun = {
      id: 'run-2027-05',
      period: '2027-05',
      status: 'PREPARED' as const,
      totals: {
        totalBasicSar: 8000,
        totalHousingSar: 2000,
        totalTransportSar: 800,
        totalGrossSar: 10800,
        totalGosiEmployeeSar: 975,
        totalGosiEmployerSar: 1175,
        totalNetDisbursedSar: 9825,
      },
      payslips: [],
    };
    mockFetchPayrollRuns.mockResolvedValue([preparedRun]);

    const auditDeferred1 = deferred<{ runId: string; period: string; anomalyCount: number; anomalies: never[] }>();
    const auditDeferred2 = deferred<{ runId: string; period: string; anomalyCount: number; anomalies: never[] }>();
    let auditCall = 0;
    mockAuditPayrollAnomalies.mockImplementation(() => {
      auditCall += 1;
      return auditCall === 1 ? auditDeferred1.promise : auditDeferred2.promise;
    });

    await act(async () => {
      root!.render(
        React.createElement(PayrollView, {
          onExportWps: () => {},
          isArabic: false,
          employees: [makeEmployee('emp-1', 'Sultan', 'EMP-001')],
          payroll: {
            currency: 'SAR',
            totalEmployees: 1,
            totals: {
              totalBasicSar: 8000,
              totalHousingSar: 2000,
              totalTransportSar: 800,
              totalGrossSar: 10800,
              totalGosiEmployeeSar: 975,
              totalGosiEmployerSar: 1175,
              totalNetDisbursedSar: 9825,
            },
          },
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const periodInput = container.querySelector('input[aria-label="Payroll Period"]') as HTMLInputElement;
    const findBtn = (label: string) =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;

    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });

    // 1) Start Run Anomaly Audit on 2027-05, switch to unprepared 2027-06, then resolve audit 1
    await act(async () => {
      findBtn('Run Anomaly Audit').click();
      await Promise.resolve();
    });
    await act(async () => {
      setInputValue(periodInput, '2027-06');
    });
    await act(async () => {
      auditDeferred1.resolve({
        runId: 'run-2027-05',
        period: '2027-05',
        anomalyCount: 0,
        anomalies: [],
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Prepare a payroll run for this period to audit anomalies.');
    expect(container.textContent).not.toContain('No anomalies detected — safe to lock.');

    // Switch back to 2027-05 and verify busyAction is NOT stuck true
    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });
    expect(findBtn('Run Anomaly Audit').disabled).toBe(false);
    expect(findBtn('1. Prepare Run').disabled).toBe(false);
    expect(findBtn('2. Review').disabled).toBe(false);

    // 2) Start Run Anomaly Audit again, switch to 2027-06, and reject audit 2 -> error banner must NOT leak and busyAction must NOT stick
    await act(async () => {
      findBtn('Run Anomaly Audit').click();
      await Promise.resolve();
    });
    await act(async () => {
      setInputValue(periodInput, '2027-06');
    });
    await act(async () => {
      auditDeferred2.reject(new Error('Audit 500 timeout'));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain('Audit 500 timeout');

    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });
    expect(findBtn('Run Anomaly Audit').disabled).toBe(false);
    expect(findBtn('1. Prepare Run').disabled).toBe(false);
    expect(findBtn('2. Review').disabled).toBe(false);
  });

  it('WorkspacesView guards loadAll against stale responses and clears admin-only state for non-admins', async () => {
    const ownerSession: UserSession = {
      token: 'tok-owner',
      user: {
        id: 'user-owner',
        employeeId: 'EMP-0',
        firstName: 'Platform',
        lastName: 'Owner',
        name: 'Platform Owner',
        email: 'owner@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Owner',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };

    const wsA = {
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS' as const,
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE' as const,
        country: 'SA',
        timezone: 'Asia/Riyadh',
        currency: 'SAR',
        leaveApprovalPolicy: 'MANAGER_THEN_HR' as const,
      },
      membership: { id: 'mem-a', role: 'OWNER' as const, sessionVersion: 1 },
      entitlements: {
        maxSeats: 250,
        payroll: true,
        sso: true,
        audit: true,
        multiBranch: true,
        claimsVault: true,
      },
      seats: {
        usedSeats: 2,
        activeMembers: 2,
        pendingInvites: 0,
        seatsPurchased: 250,
        remainingSeats: 248,
        isAtLimit: false,
      },
    };

    const wsB = {
      workspace: {
        id: 'ws-b',
        type: 'BUSINESS' as const,
        name: 'Workspace B',
        slug: 'ws-b',
        planCode: 'BUSINESS_STARTER' as const,
        country: 'SA',
        timezone: 'Asia/Riyadh',
        currency: 'SAR',
        leaveApprovalPolicy: 'MANAGER_ONLY' as const,
      },
      membership: { id: 'mem-b', role: 'EMPLOYEE' as const, sessionVersion: 1 },
      entitlements: {
        maxSeats: 25,
        payroll: true,
        sso: false,
        audit: false,
        multiBranch: false,
        claimsVault: false,
      },
      seats: {
        usedSeats: 1,
        activeMembers: 1,
        pendingInvites: 0,
        seatsPurchased: 25,
        remainingSeats: 24,
        isAtLimit: false,
      },
    };

    const slowRefreshInvitesDeferred = deferred<Array<{ id: string; workspaceId: string; email: string; role: 'EMPLOYEE'; expiresAt: string; createdAt: string }>>();
    let curRole: 'OWNER' | 'EMPLOYEE' = 'OWNER';
    let inviteCall = 0;

    mockFetchMyWorkspaces.mockResolvedValue([wsA, wsB]);
    mockFetchCurrentWorkspace.mockImplementation(() =>
      Promise.resolve(curRole === 'OWNER' ? wsA : wsB),
    );
    mockFetchWorkspaceMembers.mockResolvedValue([]);
    mockFetchWorkspaceInvites.mockImplementation(() => {
      inviteCall += 1;
      if (inviteCall === 1) {
        return Promise.resolve([
          {
            id: 'inv-initial',
            workspaceId: 'ws-a',
            email: 'owner-only@ws-a.sa',
            role: 'EMPLOYEE',
            expiresAt: '2027-01-01T00:00:00Z',
            createdAt: '2026-11-01T00:00:00Z',
          },
        ]);
      }
      return slowRefreshInvitesDeferred.promise;
    });
    mockFetchWorkspaceSso.mockResolvedValue(null);
    mockSwitchAdminWorkspace.mockImplementation(async () => {
      curRole = 'EMPLOYEE';
      return {
        ...ownerSession,
        workspace: wsB.workspace,
        membership: wsB.membership,
      };
    });

    await act(async () => {
      root!.render(
        React.createElement(WorkspacesView, {
          isArabic: false,
          session: ownerSession,
          onSessionChanged: () => {},
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Trigger Refresh (loadAll #2) which stays pending on fetchWorkspaceInvites
    const refreshBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Refresh'),
    ) as HTMLButtonElement;
    await act(async () => {
      refreshBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch to Workspace B (EMPLOYEE role -> loadAll #3 resolves fast) while loadAll #2 is still pending
    const switchBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Switch',
    ) as HTMLButtonElement;
    await act(async () => {
      switchBtn.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Resolve stale loadAll #2 (OWNER on Workspace A) with stale invite data
    await act(async () => {
      slowRefreshInvitesDeferred.resolve([
        {
          id: 'inv-stale',
          workspaceId: 'ws-a',
          email: 'late-stale@ws-a.sa',
          role: 'EMPLOYEE',
          expiresAt: '2027-01-01T00:00:00Z',
          createdAt: '2026-11-01T00:00:00Z',
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Workspace B must remain active and Invitations tab must have been cleared (no owner-only or late-stale invites)
    expect(container.textContent).toContain('Workspace B');
    const invitesTabBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Invitations' || b.textContent?.trim() === 'Team Invitations',
    ) as HTMLButtonElement;
    await act(async () => {
      invitesTabBtn.click();
    });
    expect(container.textContent).toContain('No invitations found for this workspace.');
    expect(container.textContent).not.toContain('owner-only@ws-a.sa');
    expect(container.textContent).not.toContain('late-stale@ws-a.sa');
  });

  it('PayrollView guards all loadPhase11Data slices and decouples auditingAnomaly from busyAction', async () => {
    const preparedRun = {
      id: 'run-2027-05',
      period: '2027-05',
      status: 'PREPARED' as const,
      totals: {
        totalBasicSar: 8000,
        totalHousingSar: 2000,
        totalTransportSar: 800,
        totalGrossSar: 10800,
        totalGosiEmployeeSar: 975,
        totalGosiEmployerSar: 1175,
        totalNetDisbursedSar: 9825,
      },
      payslips: [],
    };

    const mountClaimsDeferred = deferred<Array<{ id: string; userId: string; category: string; period: string; amountSar: number; isPrivateMedical: boolean; receiptUrl: string; status: string; employee?: { fullName: string } }>>();
    const mountDocsDeferred = deferred<Array<{ id: string; userId: string; documentType: string; title: string; fileUrl: string; status: string; employee?: { fullName: string } }>>();

    let loadCount = 0;
    mockFetchPayrollRuns.mockResolvedValue([preparedRun]);
    mockFetchIntegrationConfigs.mockImplementation(() => {
      loadCount += 1;
      if (loadCount === 1) return Promise.resolve({ configs: [], outboxSummary: [] });
      return Promise.resolve({
        configs: [{ provider: 'TEAMS', enabled: true, lastErrorMessage: null, lastSuccessAt: null }],
        outboxSummary: [],
      });
    });
    mockFetchAdminClaims.mockImplementation(() => {
      if (loadCount === 1) return mountClaimsDeferred.promise;
      return Promise.resolve([
        {
          id: 'claim-fresh',
          userId: 'u-1',
          category: 'MEDICAL',
          period: '2027-05',
          amountSar: 450,
          isPrivateMedical: false,
          receiptUrl: 'https://example.com/r1',
          status: 'APPROVED',
          employee: { fullName: 'Fresh Claimant' },
        },
      ]);
    });
    mockFetchAdminDocuments.mockImplementation(() => {
      if (loadCount === 1) return mountDocsDeferred.promise;
      return Promise.resolve([
        {
          id: 'doc-fresh',
          userId: 'u-1',
          documentType: 'IQAMA',
          title: 'Fresh Iqama',
          fileUrl: 'https://example.com/d1',
          status: 'VERIFIED',
          employee: { fullName: 'Fresh Claimant' },
        },
      ]);
    });
    mockPreparePayrollRunApi.mockResolvedValue(preparedRun);

    const auditDeferred1 = deferred<{ runId: string; period: string; anomalyCount: number; anomalies: never[] }>();
    const auditDeferred2 = deferred<{ runId: string; period: string; anomalyCount: number; anomalies: never[] }>();
    let auditCall = 0;
    mockAuditPayrollAnomalies.mockImplementation(() => {
      auditCall += 1;
      return auditCall === 1 ? auditDeferred1.promise : auditDeferred2.promise;
    });

    await act(async () => {
      root!.render(
        React.createElement(PayrollView, {
          onExportWps: () => {},
          isArabic: false,
          employees: [makeEmployee('emp-1', 'Sultan', 'EMP-001')],
          payroll: {
            currency: 'SAR',
            totalEmployees: 1,
            totals: {
              totalBasicSar: 8000,
              totalHousingSar: 2000,
              totalTransportSar: 800,
              totalGrossSar: 10800,
              totalGosiEmployeeSar: 975,
              totalGosiEmployerSar: 1175,
              totalNetDisbursedSar: 9825,
            },
          },
        }),
      );
      await Promise.resolve();
    });

    const periodInput = container.querySelector('input[aria-label="Payroll Period"]') as HTMLInputElement;
    const findBtn = (label: string) =>
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;

    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });

    // Trigger loadPhase11Data #2 via 1. Prepare Run while mount claims/docs are pending
    await act(async () => {
      findBtn('1. Prepare Run').click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Resolve stale mount slices afterward -> must NOT overwrite fresh slices
    await act(async () => {
      mountClaimsDeferred.resolve([
        {
          id: 'claim-stale',
          userId: 'u-stale',
          category: 'PETROL',
          period: '2027-05',
          amountSar: 100,
          isPrivateMedical: false,
          receiptUrl: 'https://example.com/stale',
          status: 'PENDING_HR',
          employee: { fullName: 'Stale Claimant' },
        },
      ]);
      mountDocsDeferred.resolve([
        {
          id: 'doc-stale',
          userId: 'u-stale',
          documentType: 'PASSPORT',
          title: 'Stale Passport',
          fileUrl: 'https://example.com/stale-doc',
          status: 'PENDING_VERIFICATION',
          employee: { fullName: 'Stale Claimant' },
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Fresh Claimant');
    expect(container.textContent).toContain('Fresh Iqama');
    expect(container.textContent).not.toContain('Stale Claimant');
    expect(container.textContent).not.toContain('Stale Passport');

    // Start Run Anomaly Audit on 2027-05 (pending), switch to 2027-06 -> 1. Prepare Run MUST stay enabled
    await act(async () => {
      findBtn('Run Anomaly Audit').click();
      await Promise.resolve();
    });
    expect(findBtn('Run Anomaly Audit').disabled).toBe(true);
    expect(findBtn('1. Prepare Run').disabled).toBe(false);

    await act(async () => {
      setInputValue(periodInput, '2027-06');
    });
    expect(findBtn('1. Prepare Run').disabled).toBe(false);

    // Switch back to 2027-05 -> all 3 buttons (1. Prepare Run, 2. Review, Run Anomaly Audit) enabled immediately
    await act(async () => {
      setInputValue(periodInput, '2027-05');
    });
    expect(findBtn('1. Prepare Run').disabled).toBe(false);
    expect(findBtn('2. Review').disabled).toBe(false);
    expect(findBtn('Run Anomaly Audit').disabled).toBe(false);

    // Start second audit (auditDeferred2), then reject abandoned auditDeferred1 -> no error leak & button stays disabled until auditDeferred2 settles
    await act(async () => {
      findBtn('Run Anomaly Audit').click();
      await Promise.resolve();
    });
    expect(findBtn('Run Anomaly Audit').disabled).toBe(true);

    await act(async () => {
      auditDeferred1.reject(new Error('Stale Audit 500'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('Stale Audit 500');
    expect(findBtn('Run Anomaly Audit').disabled).toBe(true);

    await act(async () => {
      auditDeferred2.resolve({
        runId: 'run-2027-05',
        period: '2027-05',
        anomalyCount: 0,
        anomalies: [],
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(findBtn('Run Anomaly Audit').disabled).toBe(false);
    expect(container.textContent).toContain('No anomalies detected — safe to lock.');
  });

  it('EmployeesView preserves fast addChecklistTask when slow getEmployeeChecklist resolves and resets newTaskFlow', async () => {
    const empA = makeEmployee('emp-a', 'Alice A', 'EMP-001');
    mockFetchEmployees.mockResolvedValue({
      items: [
        {
          id: empA.id,
          employeeId: empA.employeeId,
          firstName: 'Alice',
          lastName: 'A',
          email: empA.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101010',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const slowGetDeferred = deferred<Array<{ id: string; title: string; flow: 'ONBOARDING' | 'OFFBOARDING'; status: 'PENDING' | 'DONE'; category: string }>>();
    mockGetEmployeeChecklist.mockImplementation(() => slowGetDeferred.promise);
    mockAddChecklistTask.mockResolvedValue({
      id: 't-new',
      title: 'Laptop Setup',
      flow: 'OFFBOARDING',
      status: 'PENDING',
      category: 'HR',
    });

    await act(async () => {
      root!.render(
        React.createElement(EmployeesView, {
          isArabic: false,
          branches: [],
          managers: [],
          onChanged: async () => {},
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const actionMenuBtn = container.querySelector(
      'button[title="Actions"]',
    ) as HTMLButtonElement;
    await act(async () => {
      actionMenuBtn.click();
    });
    const checklistBtn = container.querySelector(
      'button[title="Onboarding / Offboarding Checklist"]',
    ) as HTMLButtonElement;
    await act(async () => {
      checklistBtn.click();
    });

    const flowSelect = container.querySelector('select[aria-label="Checklist flow"]') as HTMLSelectElement;
    const titleInput = container.querySelector('input[placeholder="New task title..."]') as HTMLInputElement;
    const form = titleInput.closest('form') as HTMLFormElement;

    await act(async () => {
      flowSelect.value = 'OFFBOARDING';
      flowSelect.dispatchEvent(new Event('change', { bubbles: true }));
      setInputValue(titleInput, 'Laptop Setup');
    });
    expect(flowSelect.value).toBe('OFFBOARDING');

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Laptop Setup');

    // Now slow GET resolves -> must merge and keep BOTH Existing HR Doc and Laptop Setup
    await act(async () => {
      slowGetDeferred.resolve([
        { id: 't-old', title: 'Existing HR Doc', flow: 'ONBOARDING', status: 'PENDING', category: 'HR' },
      ]);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Existing HR Doc');
    expect(container.textContent).toContain('Laptop Setup');

    // Close and reopen -> flow select must reset to ONBOARDING
    const closeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close',
    ) as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });

    mockGetEmployeeChecklist.mockResolvedValue([]);
    await act(async () => {
      actionMenuBtn.click();
    });
    await act(async () => {
      (
        container.querySelector(
          'button[title="Onboarding / Offboarding Checklist"]',
        ) as HTMLButtonElement
      ).click();
      await Promise.resolve();
    });

    const reopenedFlowSelect = container.querySelector('select[aria-label="Checklist flow"]') as HTMLSelectElement;
    expect(reopenedFlowSelect.value).toBe('ONBOARDING');
  });

  it('PlatformWorkspacesView guards loadTenants search race and App guards child mutation onChanged with sessionEpochRef', async () => {
    const adminSession: UserSession = {
      token: 'tok-a',
      user: {
        id: 'user-a',
        employeeId: 'EMP-A0',
        firstName: 'User',
        lastName: 'A',
        name: 'User A',
        email: 'a@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Operator',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Tenant A',
        slug: 'tenant-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };

    const tenantARec = {
      id: 'ws-a',
      type: 'BUSINESS' as const,
      name: 'Alpha Corp',
      slug: 'alpha-corp',
      country: 'SA',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      planCode: 'ENTERPRISE' as const,
      status: 'ACTIVE' as const,
      createdAt: '2026-01-01T00:00:00Z',
      owner: { id: 'u-1', email: 'a@alpha.sa', fullName: 'Alpha Owner' },
      entitlements: {
        maxSeats: 100,
        payroll: true,
        sso: true,
        audit: true,
        multiBranch: true,
        claimsVault: true,
      },
      seats: {
        usedSeats: 5,
        activeMembers: 5,
        pendingInvites: 0,
        seatsPurchased: 100,
        remainingSeats: 95,
        isAtLimit: false,
      },
    };
    const tenantBRec = {
      ...tenantARec,
      id: 'ws-b',
      name: 'Beta Logistics',
      slug: 'beta-logistics',
      owner: { id: 'u-2', email: 'b@beta.sa', fullName: 'Beta Owner' },
    };

    const searchDeferred1 = deferred<typeof tenantARec[]>();
    const searchDeferred2 = deferred<typeof tenantARec[]>();
    mockFetchPlatformWorkspaces.mockImplementation((q?: string) => {
      if (!q) return Promise.resolve([tenantARec, tenantBRec]);
      if (q === 'a') return searchDeferred1.promise;
      return searchDeferred2.promise;
    });

    await act(async () => {
      root!.render(
        React.createElement(PlatformWorkspacesView, {
          isArabic: false,
          session: adminSession,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const searchInput = container.querySelector(
      'input[placeholder*="Search by company name"]',
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, 'a');
      await Promise.resolve();
    });
    await act(async () => {
      setInputValue(searchInput, 'beta');
      searchDeferred2.resolve([tenantBRec]);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      searchDeferred1.resolve([tenantARec]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Beta Logistics');
    expect(container.textContent).not.toContain('Alpha Corp');

    // Part 2: App child mutation callback (EmployeesView onChanged) guarded by sessionEpochRef
    await act(async () => {
      root!.unmount();
    });
    root = createRoot(container);
    window.history.replaceState(null, '', '/employees');

    const empA1 = makeEmployee('emp-a1', 'Tenant A One', 'EMP-A1');
    const empA2 = makeEmployee('emp-a2', 'Tenant A Two', 'EMP-A2');
    const empB = makeEmployee('emp-b', 'Tenant B Only', 'EMP-B1');

    const userBSession: UserSession = {
      ...adminSession,
      token: 'tok-b',
      user: {
        ...adminSession.user,
        id: 'user-b',
        email: 'b@macqhr.sa',
        role: 'HR_ADMIN',
        isPlatformAdmin: false,
      },
      workspace: {
        id: 'ws-b',
        type: 'BUSINESS',
        name: 'Tenant B',
        slug: 'tenant-b',
        planCode: 'BUSINESS_STARTER',
      },
      membership: { id: 'mem-b', role: 'HR_ADMIN', sessionVersion: 1 },
    };

    mockGetStoredAdminSession.mockReturnValue(adminSession);
    mockLoginAdmin.mockResolvedValue(userBSession);
    mockResetEmployeePassword.mockResolvedValue({ temporaryPassword: 'Temp123!' });
    mockFetchEmployees.mockResolvedValue({
      items: [
        {
          id: empA1.id,
          employeeId: empA1.employeeId,
          firstName: 'Tenant',
          lastName: 'A One',
          email: empA1.email,
          jobTitle: 'Engineer',
          role: 'EMPLOYEE',
          department: 'Engineering',
          branch: { id: 'br-1', name: 'Riyadh HQ' },
          isActive: true,
          isRemoteAllowed: false,
          isSaudi: true,
          nationalId: '1010101010',
          basicSalarySar: 8000,
          housingAllowanceSar: 2000,
          transportAllowanceSar: 800,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    });

    const staleMutationRefreshDeferred = deferred<AdminEmployee[]>();
    let adminEmpCall = 0;
    mockFetchAdminEmployees.mockImplementation(() => {
      adminEmpCall += 1;
      if (adminEmpCall === 1) return Promise.resolve([empA1]);
      if (adminEmpCall === 2) return staleMutationRefreshDeferred.promise;
      return Promise.resolve([empB]);
    });
    mockFetchAdminBranches.mockResolvedValue([]);
    mockFetchAdminLeaves.mockResolvedValue([]);
    mockFetchAdminAttendance.mockResolvedValue([]);
    mockFetchAdminPayrollSummary.mockResolvedValue({
      currency: 'SAR',
      totalEmployees: 1,
      totals: {
        totalBasicSar: 8000,
        totalHousingSar: 2000,
        totalTransportSar: 800,
        totalGrossSar: 10800,
        totalGosiEmployeeSar: 975,
        totalGosiEmployerSar: 1175,
        totalNetDisbursedSar: 9825,
      },
    });

    await act(async () => {
      root!.render(React.createElement(App));
      await vi.dynamicImportSettled();
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });

    const actionMenuBtn = container.querySelector('button[title="Actions"]') as HTMLButtonElement;
    expect(actionMenuBtn).toBeTruthy();
    await act(async () => {
      actionMenuBtn.click();
    });
    const resetBtn = container.querySelector('button[title="Reset password"]') as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();

    // Trigger reset password -> onChanged() starts fetchAdminEmployees() #2 (pending)
    await act(async () => {
      resetBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Sign out while Tenant A's onChanged refresh is still pending
    const signOutBtn = Array.from(container.querySelectorAll('button')).find(
      (b) =>
        b.textContent?.toLowerCase().includes('sign out') ||
        b.getAttribute('aria-label')?.toLowerCase().includes('sign out'),
    ) as HTMLButtonElement;
    await act(async () => {
      signOutBtn.click();
      await Promise.resolve();
    });

    // Sign in as User B (lands on Overview with 1 employee)
    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    const passInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const loginForm = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      setInputValue(emailInput, 'b@macqhr.sa');
      setInputValue(passInput, 'Password123!');
    });
    await act(async () => {
      loginForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.dynamicImportSettled();
      await new Promise((r) => setTimeout(r, 20));
    });

    // Now resolve Tenant A's stale onChanged refresh with 2 employees -> epoch guard must ignore it
    await act(async () => {
      staleMutationRefreshDeferred.resolve([empA1, empA2]);
      await Promise.resolve();
      await Promise.resolve();
    });

    const kpiCard = Array.from(container.querySelectorAll('div')).find(
      (d) =>
        d.textContent?.includes('Total Workforce') &&
        d.textContent?.includes('Active Staff'),
    );
    expect(kpiCard?.textContent).toContain('1');
    expect(kpiCard?.textContent).not.toContain('2Active Staff');
  });

  it('WorkspacesView resets all SSO form fields, groupRows, and issuedToken on workspace switch while preserving issuedToken after handleSendInvite', async () => {
    const ownerSession: UserSession = {
      token: 'tok-owner',
      user: {
        id: 'user-owner',
        employeeId: 'EMP-0',
        firstName: 'Platform',
        lastName: 'Owner',
        name: 'Platform Owner',
        email: 'owner@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Owner',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };

    const makeWs = (id: string, name: string, role: 'OWNER' | 'EMPLOYEE') => ({
      workspace: {
        id,
        type: 'BUSINESS' as const,
        name,
        slug: id,
        planCode: 'ENTERPRISE' as const,
        country: 'SA',
        timezone: 'Asia/Riyadh',
        currency: 'SAR',
        leaveApprovalPolicy: 'MANAGER_THEN_HR' as const,
      },
      membership: { id: `mem-${id}`, role, sessionVersion: 1 },
      entitlements: {
        maxSeats: 250,
        payroll: true,
        sso: true,
        audit: true,
        multiBranch: true,
        claimsVault: true,
      },
      seats: {
        usedSeats: 2,
        activeMembers: 2,
        pendingInvites: 0,
        seatsPurchased: 250,
        remainingSeats: 248,
        isAtLimit: false,
      },
    });

    const wsA = makeWs('ws-a', 'Workspace A', 'OWNER');
    const wsB = makeWs('ws-b', 'Workspace B', 'OWNER');
    const wsC = makeWs('ws-c', 'Workspace C', 'EMPLOYEE');

    const ssoConfigA = {
      connection: {
        workspaceId: 'ws-a',
        provider: 'GOOGLE' as const,
        domain: 'alpha-sso.com',
        tenantId: 'tenant-alpha',
        clientId: 'client-alpha',
        clientSecretMasked: '****9999',
        enforced: true,
        autoProvision: true,
        allowHrGroupMapping: true,
        defaultRole: 'MANAGER' as const,
        status: 'VERIFIED' as const,
      },
      groupMappings: [
        {
          id: 'gm-1',
          providerGroupId: 'grp-alpha-1',
          providerGroupName: 'Alpha Admins',
          role: 'HR_ADMIN' as const,
        },
      ],
    };

    let activeWs = wsA;
    mockFetchMyWorkspaces.mockResolvedValue([wsA, wsB, wsC]);
    mockFetchCurrentWorkspace.mockImplementation(() => Promise.resolve(activeWs));
    mockFetchWorkspaceMembers.mockResolvedValue([]);
    mockFetchWorkspaceInvites.mockResolvedValue([]);
    mockFetchWorkspaceSso.mockImplementation(() => {
      if (activeWs.workspace.id === 'ws-a') return Promise.resolve(ssoConfigA);
      return Promise.reject(new Error('SSO 500'));
    });
    mockCreateWorkspaceInvite.mockResolvedValue({
      invite: {
        id: 'inv-ws-a',
        workspaceId: 'ws-a',
        email: 'teammate@alpha.sa',
        role: 'EMPLOYEE',
        expiresAt: '2027-01-01T00:00:00Z',
        createdAt: '2026-11-01T00:00:00Z',
      },
      inviteToken: 'tok-ws-a',
    });
    mockSwitchAdminWorkspace.mockImplementation(async (workspaceId: string) => {
      activeWs = workspaceId === 'ws-b' ? wsB : workspaceId === 'ws-c' ? wsC : wsA;
      return {
        ...ownerSession,
        workspace: activeWs.workspace,
        membership: activeWs.membership,
      };
    });

    await act(async () => {
      root!.render(
        React.createElement(WorkspacesView, {
          isArabic: false,
          session: ownerSession,
          onSessionChanged: () => {},
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const clickSubTab = async (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;
      await act(async () => {
        btn.click();
      });
    };

    const switchBtnFor = (name: string) => {
      const p = Array.from(container.querySelectorAll('p')).find(
        (el) => el.textContent?.trim() === name,
      );
      const card = p?.closest('div')?.parentElement;
      return Array.from(card?.querySelectorAll('button') ?? []).find(
        (b) => b.textContent?.trim() === 'Switch',
      ) as HTMLButtonElement;
    };

    // 1) Send an invite on wsA -> handleSendInvite calls loadAll() on same workspace -> issuedToken must remain rendered
    await clickSubTab('Invitations');
    const inviteEmailInput = container.querySelector(
      'input[placeholder="teammate@company.com"]',
    ) as HTMLInputElement;
    const inviteForm = inviteEmailInput.closest('form') as HTMLFormElement;
    await act(async () => {
      setInputValue(inviteEmailInput, 'teammate@alpha.sa');
    });
    await act(async () => {
      inviteForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('/?invite=tok-ws-a');

    // 2) Open SSO & Group Mapping on wsA -> all 11 SSO fields + groupRows populated, type unsaved secret
    await clickSubTab('SSO & Group Mapping');
    const getSsoControls = () => {
      const ssoForm = container
        .querySelector('input[placeholder="company.com"]')
        ?.closest('form') as HTMLFormElement;
      return {
        ssoForm,
        selects: Array.from(ssoForm.querySelectorAll('select')) as HTMLSelectElement[],
        textInputs: Array.from(
          ssoForm.querySelectorAll('input[type="text"]'),
        ) as HTMLInputElement[],
        secretInput: ssoForm.querySelector('input[type="password"]') as HTMLInputElement,
        checkboxes: Array.from(
          ssoForm.querySelectorAll('input[type="checkbox"]'),
        ) as HTMLInputElement[],
        groupIdInputs: Array.from(
          ssoForm.querySelectorAll('input[placeholder="Group ID"]'),
        ) as HTMLInputElement[],
      };
    };

    const ssoA = getSsoControls();
    expect(ssoA.selects[0].value).toBe('GOOGLE');
    expect(ssoA.textInputs[0].value).toBe('alpha-sso.com');
    expect(ssoA.selects[1].value).toBe('VERIFIED');
    expect(ssoA.textInputs[1].value).toBe('tenant-alpha');
    expect(ssoA.textInputs[2].value).toBe('client-alpha');
    expect(ssoA.checkboxes.map((c) => c.checked)).toEqual([true, true, true]);
    expect(ssoA.selects[2].value).toBe('MANAGER');
    expect(ssoA.groupIdInputs).toHaveLength(1);
    expect(ssoA.groupIdInputs[0].value).toBe('grp-alpha-1');
    expect(container.textContent).toContain('Secret: ****9999');

    await act(async () => {
      setInputValue(ssoA.secretInput, 'unsaved-secret-alpha');
    });
    expect(ssoA.secretInput.value).toBe('unsaved-secret-alpha');

    // 3) Switch to wsB (OWNER, fetchWorkspaceSso rejects -> null) -> SSO fields, groupRows, secret & issuedToken reset
    await clickSubTab('Workspaces & Plan');
    await act(async () => {
      switchBtnFor('Workspace B').click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await clickSubTab('SSO & Group Mapping');
    const ssoB = getSsoControls();
    expect(ssoB.selects[0].value).toBe('MICROSOFT');
    expect(ssoB.textInputs[0].value).toBe('');
    expect(ssoB.selects[1].value).toBe('DRAFT');
    expect(ssoB.textInputs[1].value).toBe('');
    expect(ssoB.textInputs[2].value).toBe('');
    expect(ssoB.secretInput.value).toBe('');
    expect(ssoB.checkboxes.map((c) => c.checked)).toEqual([false, false, false]);
    expect(ssoB.selects[2].value).toBe('EMPLOYEE');
    expect(ssoB.groupIdInputs).toHaveLength(0);
    expect(container.textContent).not.toContain('Secret: ****9999');
    expect(container.textContent).not.toContain('alpha-sso.com');

    await clickSubTab('Invitations');
    expect(container.textContent).not.toContain('/?invite=tok-ws-a');

    // 4) Switch back to wsA (re-populates SSO + unsaved secret), then switch to wsC (EMPLOYEE -> non-admin else branch)
    await clickSubTab('Workspaces & Plan');
    await act(async () => {
      switchBtnFor('Workspace A').click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await clickSubTab('SSO & Group Mapping');
    await act(async () => {
      setInputValue(getSsoControls().secretInput, 'unsaved-secret-2');
    });

    await clickSubTab('Workspaces & Plan');
    await act(async () => {
      switchBtnFor('Workspace C').click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await clickSubTab('SSO & Group Mapping');
    const ssoC = getSsoControls();
    expect(ssoC.selects[0].value).toBe('MICROSOFT');
    expect(ssoC.textInputs[0].value).toBe('');
    expect(ssoC.textInputs[0].disabled).toBe(true);
    expect(ssoC.selects[1].value).toBe('DRAFT');
    expect(ssoC.textInputs[1].value).toBe('');
    expect(ssoC.textInputs[2].value).toBe('');
    expect(ssoC.secretInput.value).toBe('');
    expect(ssoC.checkboxes.map((c) => c.checked)).toEqual([false, false, false]);
    expect(ssoC.selects[2].value).toBe('EMPLOYEE');
    expect(ssoC.groupIdInputs).toHaveLength(0);
  });

  it('Header and CopilotModal reset response/question/error on workspace switch, disable quick prompts while loading, and ignore stale askCopilot responses', async () => {
    const baseSession: UserSession = {
      token: 'tok-1',
      user: {
        id: 'user-1',
        employeeId: 'EMP-1',
        firstName: 'Platform',
        lastName: 'Owner',
        name: 'Platform Owner',
        email: 'owner@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Owner',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };

    const wsB: UserSession = {
      ...baseSession,
      workspace: {
        id: 'ws-b',
        type: 'BUSINESS',
        name: 'Workspace B',
        slug: 'ws-b',
        planCode: 'BUSINESS_STARTER',
      },
    };

    const copilotDeferred1 = deferred<{
      intent: string;
      answer: string;
      cards: Array<{ title: string; value: string }>;
      suggestedActions: string[];
    }>();
    const copilotDeferred2 = deferred<{
      intent: string;
      answer: string;
      cards: Array<{ title: string; value: string }>;
      suggestedActions: string[];
    }>();

    let call = 0;
    mockAskCopilot.mockImplementation(() => {
      call += 1;
      if (call === 1) return copilotDeferred1.promise;
      return copilotDeferred2.promise;
    });

    const renderHeader = async (session: UserSession) => {
      await act(async () => {
        root!.render(
          React.createElement(Header, {
            currentTab: 'overview',
            onSelectTab: () => {},
            isDark: false,
            onToggleTheme: () => {},
            isArabic: false,
            onToggleLanguage: () => {},
            onToggleMobileDrawer: () => {},
            session,
            onLogout: () => {},
          }),
        );
      });
    };

    await renderHeader(baseSession);

    const openCopilotBtn = container.querySelector(
      'button[title="Shiftly AI Copilot"]',
    ) as HTMLButtonElement;
    await act(async () => {
      openCopilotBtn.click();
    });

    const quickBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Who is off today?'),
    ) as HTMLButtonElement;
    await act(async () => {
      quickBtn.click();
      await Promise.resolve();
    });

    // Quick-prompt buttons and Ask button are disabled while loading
    const quickBtnsDuringLoad = ['Who is off today?', 'Pending approvals', 'Expiring documents', 'Latest payroll run'].map(
      (label) =>
        Array.from(document.body.querySelectorAll('button')).find((b) =>
          b.textContent?.includes(label),
        ) as HTMLButtonElement,
    );
    expect(quickBtnsDuringLoad.every((b) => b.disabled)).toBe(true);

    // Resolve first answer on wsA
    await act(async () => {
      copilotDeferred1.resolve({
        intent: 'LEAVE',
        answer: 'Workspace A Secret Answer',
        cards: [{ title: 'Off Today', value: '4' }],
        suggestedActions: [],
      });
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('Workspace A Secret Answer');
    expect(quickBtnsDuringLoad.every((b) => !b.disabled)).toBe(true);

    // Start a second in-flight request, then switch workspace to wsB -> modal resets and ignores stale answer
    const secondQuickBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Pending approvals'),
    ) as HTMLButtonElement;
    await act(async () => {
      secondQuickBtn.click();
      await Promise.resolve();
    });

    await renderHeader(wsB);

    const inputAfterSwitch = document.body.querySelector(
      'input[placeholder*="Ask about leaves"]',
    ) as HTMLInputElement;
    expect(inputAfterSwitch.value).toBe('');
    expect(document.body.textContent).not.toContain('Workspace A Secret Answer');

    await act(async () => {
      copilotDeferred2.resolve({
        intent: 'APPROVALS',
        answer: 'Late Workspace A Answer',
        cards: [],
        suggestedActions: [],
      });
      await Promise.resolve();
    });
    expect(document.body.textContent).not.toContain('Late Workspace A Answer');

    // Direct CopilotModal prop workspaceId change clears error/question/response and drops stale rejections
    await act(async () => {
      root!.unmount();
    });
    root = createRoot(container);

    const directStaleDeferred = deferred<never>();
    mockAskCopilot.mockReturnValue(directStaleDeferred.promise);

    await act(async () => {
      root!.render(
        React.createElement(CopilotModal, {
          open: true,
          onClose: () => {},
          isArabic: false,
          workspaceId: 'ws-1',
        }),
      );
    });

    const directInput = document.body.querySelector(
      'input[placeholder*="Ask about leaves"]',
    ) as HTMLInputElement;
    const directForm = directInput.closest('form') as HTMLFormElement;
    await act(async () => {
      setInputValue(directInput, 'Check ws-1');
    });
    await act(async () => {
      directForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    // Switch workspaceId prop directly while request is pending, then reject stale ws-1 request
    await act(async () => {
      root!.render(
        React.createElement(CopilotModal, {
          open: true,
          onClose: () => {},
          isArabic: false,
          workspaceId: 'ws-2',
        }),
      );
    });
    await act(async () => {
      directStaleDeferred.reject(new Error('Stale ws-1 failure'));
      await Promise.resolve();
    });

    expect(directInput.value).toBe('');
    expect(document.body.textContent).not.toContain('Stale ws-1 failure');
  });

  it('client.ts 401 interceptor ignores stale Bearer old-token 401 when session holds new-token, while clearing on matching token and exempting auth endpoints', async () => {
    const oldSession: UserSession = {
      token: 'old-token',
      user: {
        id: 'u-1',
        employeeId: 'EMP-1',
        firstName: 'Test',
        lastName: 'Admin',
        name: 'Test Admin',
        email: 'admin@macqhr.sa',
        role: 'HR_ADMIN',
        department: 'HR',
        jobTitle: 'HR Admin',
        canAccessWebAdmin: true,
        isPlatformAdmin: false,
      },
    };
    const newSession: UserSession = { ...oldSession, token: 'new-token' };

    let expiredCount = 0;
    const onExpired = () => {
      expiredCount += 1;
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);

    const origAdapter = apiClient.defaults.adapter;
    const staleGate = deferred<void>();

    try {
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/test-stale') {
          await staleGate.promise;
        }
        throw new AxiosError(
          'Unauthorized',
          'ERR_BAD_REQUEST',
          config as InternalAxiosRequestConfig,
          null,
          {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            config: config as InternalAxiosRequestConfig,
            data: { message: 'Unauthorized' },
          },
        );
      };

      // 1) Fire request stamped with Bearer old-token, then switch active session to new-token before 401 arrives
      mockGetStoredAdminSession.mockReturnValue(oldSession);
      const stalePromise = apiClient.get('/test-stale').catch((err) => err);
      await Promise.resolve();

      mockGetStoredAdminSession.mockReturnValue(newSession);
      staleGate.resolve();
      await stalePromise;

      expect(mockClearAdminSession).not.toHaveBeenCalled();
      expect(expiredCount).toBe(0);

      // 2) Exempted auth endpoints (/auth/register, /auth/discover) must NOT trigger session expiration
      await apiClient.post('/auth/discover', { email: 'a@b.sa' }).catch((err) => err);
      await apiClient.post('/auth/register', { email: 'a@b.sa' }).catch((err) => err);
      expect(mockClearAdminSession).not.toHaveBeenCalled();
      expect(expiredCount).toBe(0);

      // 3) Matching Bearer new-token 401 DOES clear session and dispatch SESSION_EXPIRED_EVENT
      await apiClient.get('/test-current').catch((err) => err);
      expect(mockClearAdminSession).toHaveBeenCalledTimes(1);
      expect(expiredCount).toBe(1);
    } finally {
      apiClient.defaults.adapter = origAdapter;
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    }
  });

  it('AuditLogsView loadPage ignores superseded filter/page responses and rejections', async () => {
    mockFetchHttpRequestLogs.mockResolvedValue([]);

    const mountDeferred = deferred<{
      items: Array<{ id: string; action: string; resource: string; detailsJson: null; ipAddress: string | null; createdAt: string; actor: null }>;
      page: number;
      pageSize: number;
      maxPages: number;
      total: number;
      windowTotal: number;
      totalPages: number;
    }>();
    const branchDeferred = deferred<{
      items: Array<{ id: string; action: string; resource: string; detailsJson: null; ipAddress: string | null; createdAt: string; actor: null }>;
      page: number;
      pageSize: number;
      maxPages: number;
      total: number;
      windowTotal: number;
      totalPages: number;
    }>();
    const payrollDeferred = deferred<{
      items: Array<{ id: string; action: string; resource: string; detailsJson: null; ipAddress: string | null; createdAt: string; actor: null }>;
      page: number;
      pageSize: number;
      maxPages: number;
      total: number;
      windowTotal: number;
      totalPages: number;
    }>();
    const leaveDeferred = deferred<{
      items: Array<{ id: string; action: string; resource: string; detailsJson: null; ipAddress: string | null; createdAt: string; actor: null }>;
      page: number;
      pageSize: number;
      maxPages: number;
      total: number;
      windowTotal: number;
      totalPages: number;
    }>();

    mockFetchAuditLogs.mockImplementation((q?: { resource?: string; action?: string }) => {
      if (q?.action === 'PAYROLL_') return payrollDeferred.promise;
      if (q?.action === 'LEAVE_') return leaveDeferred.promise;
      if (q?.resource === 'Branch') return branchDeferred.promise;
      return mountDeferred.promise;
    });

    await act(async () => {
      root!.render(React.createElement(AuditLogsView, { isArabic: false }));
      await Promise.resolve();
    });

    const resourceSelect = container.querySelector(
      'select[aria-label="Filter by resource"]',
    ) as HTMLSelectElement;
    const actionSelect = container.querySelector(
      'select[aria-label="Filter by action"]',
    ) as HTMLSelectElement;

    // Switch resource filter to Branch while initial mount request is pending
    await act(async () => {
      resourceSelect.value = 'Branch';
      resourceSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });

    await act(async () => {
      branchDeferred.resolve({
        items: [
          {
            id: 'log-branch-1',
            action: 'BRANCH_CREATED',
            resource: 'Branch',
            detailsJson: null,
            ipAddress: '127.0.0.1',
            createdAt: '2026-11-26T10:00:00Z',
            actor: null,
          },
        ],
        page: 1,
        pageSize: 50,
        maxPages: 20,
        total: 1,
        windowTotal: 1,
        totalPages: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('BRANCH_CREATED');

    // Reject superseded mount request -> must NOT overwrite Branch logs or show error banner
    await act(async () => {
      mountDeferred.reject(new Error('Stale mount 500'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('BRANCH_CREATED');
    expect(container.textContent).not.toContain('Stale mount 500');
    expect(container.textContent).not.toContain('Unable to load system audit logs.');

    // Rapid action filter switch: PAYROLL_ (slow) -> LEAVE_ (fast) -> stale PAYROLL_ resolves later
    await act(async () => {
      actionSelect.value = 'PAYROLL_';
      actionSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      actionSelect.value = 'LEAVE_';
      actionSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });

    await act(async () => {
      leaveDeferred.resolve({
        items: [
          {
            id: 'log-leave-1',
            action: 'LEAVE_APPROVED',
            resource: 'LeaveRequest',
            detailsJson: null,
            ipAddress: '127.0.0.1',
            createdAt: '2026-11-26T11:00:00Z',
            actor: null,
          },
        ],
        page: 1,
        pageSize: 50,
        maxPages: 20,
        total: 1,
        windowTotal: 1,
        totalPages: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('LEAVE_APPROVED');

    await act(async () => {
      payrollDeferred.resolve({
        items: [
          {
            id: 'log-payroll-stale',
            action: 'PAYROLL_LOCKED',
            resource: 'Payroll',
            detailsJson: null,
            ipAddress: '127.0.0.1',
            createdAt: '2026-11-26T09:00:00Z',
            actor: null,
          },
        ],
        page: 1,
        pageSize: 50,
        maxPages: 20,
        total: 1,
        windowTotal: 1,
        totalPages: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('LEAVE_APPROVED');
    expect(container.textContent).not.toContain('PAYROLL_LOCKED');
  });

  it('WorkspacesView clears current, members, settings, and isOwner before loadAll when post-switch fetchCurrentWorkspace rejects', async () => {
    const ownerSession: UserSession = {
      token: 'tok-owner',
      user: {
        id: 'user-owner',
        employeeId: 'EMP-0',
        firstName: 'Platform',
        lastName: 'Owner',
        name: 'Platform Owner',
        email: 'owner@macqhr.sa',
        role: 'SUPER_ADMIN',
        department: 'Platform',
        jobTitle: 'Owner',
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
      },
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS',
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE',
      },
      membership: { id: 'mem-a', role: 'OWNER', sessionVersion: 1 },
    };

    const wsA = {
      workspace: {
        id: 'ws-a',
        type: 'BUSINESS' as const,
        name: 'Workspace A',
        slug: 'ws-a',
        planCode: 'ENTERPRISE' as const,
        country: 'SA',
        timezone: 'Asia/Riyadh',
        currency: 'SAR',
        leaveApprovalPolicy: 'MANAGER_THEN_HR' as const,
      },
      membership: { id: 'mem-a', role: 'OWNER' as const, sessionVersion: 1 },
      entitlements: {
        maxSeats: 250,
        payroll: true,
        sso: true,
        audit: true,
        multiBranch: true,
        claimsVault: true,
      },
      seats: {
        usedSeats: 2,
        activeMembers: 2,
        pendingInvites: 0,
        seatsPurchased: 250,
        remainingSeats: 248,
        isAtLimit: false,
      },
    };

    const wsC = {
      workspace: {
        id: 'ws-c',
        type: 'BUSINESS' as const,
        name: 'Workspace C',
        slug: 'ws-c',
        planCode: 'BUSINESS_STARTER' as const,
        country: 'AE',
        timezone: 'Asia/Dubai',
        currency: 'AED',
        leaveApprovalPolicy: 'MANAGER_ONLY' as const,
      },
      membership: { id: 'mem-c', role: 'EMPLOYEE' as const, sessionVersion: 1 },
      entitlements: {
        maxSeats: 25,
        payroll: true,
        sso: false,
        audit: false,
        multiBranch: false,
        claimsVault: false,
      },
      seats: {
        usedSeats: 1,
        activeMembers: 1,
        pendingInvites: 0,
        seatsPurchased: 25,
        remainingSeats: 24,
        isAtLimit: false,
      },
    };

    const ssoConfigA = {
      connection: {
        workspaceId: 'ws-a',
        provider: 'GOOGLE' as const,
        domain: 'alpha-sso.com',
        tenantId: 'tenant-alpha',
        clientId: 'client-alpha',
        clientSecretMasked: '****9999',
        enforced: true,
        autoProvision: true,
        allowHrGroupMapping: true,
        defaultRole: 'MANAGER' as const,
        status: 'VERIFIED' as const,
      },
      groupMappings: [
        {
          id: 'gm-1',
          providerGroupId: 'grp-alpha-1',
          providerGroupName: 'Alpha Admins',
          role: 'HR_ADMIN' as const,
        },
      ],
    };

    let switchedToC = false;
    mockFetchMyWorkspaces.mockResolvedValue([wsA, wsC]);
    mockFetchCurrentWorkspace.mockImplementation(() => {
      if (switchedToC) return Promise.reject(new Error('Current WS 500'));
      return Promise.resolve(wsA);
    });
    mockFetchWorkspaceMembers.mockResolvedValue([
      {
        id: 'mem-alice',
        workspaceId: 'ws-a',
        userId: 'u-alice',
        role: 'OWNER',
        status: 'ACTIVE',
        isRemoteAllowed: false,
        user: {
          id: 'u-alice',
          email: 'alice@alpha.sa',
          firstName: 'Alice',
          lastName: 'Alpha',
          fullName: 'Alice Alpha',
        },
      },
    ]);
    mockFetchWorkspaceInvites.mockResolvedValue([]);
    mockFetchWorkspaceSso.mockResolvedValue(ssoConfigA);
    mockSwitchAdminWorkspace.mockImplementation(async (workspaceId: string) => {
      expect(workspaceId).toBe('ws-c');
      switchedToC = true;
      return {
        ...ownerSession,
        workspace: wsC.workspace,
        membership: wsC.membership,
      };
    });

    const StatefulWrapper: React.FC = () => {
      const [sess, setSess] = React.useState<UserSession>(ownerSession);
      return React.createElement(WorkspacesView, {
        isArabic: false,
        session: sess,
        onSessionChanged: setSess,
      });
    };

    await act(async () => {
      root!.render(React.createElement(StatefulWrapper));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const clickTab = async (label: string) => {
      const btn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;
      await act(async () => {
        btn.click();
      });
    };

    // Confirm Workspace A owner state is loaded initially
    await clickTab('Members & Roles');
    expect(container.textContent).toContain('Workspace A — Members & Roles');
    expect(container.textContent).toContain('alice@alpha.sa');

    await clickTab('SSO & Group Mapping');
    expect(container.textContent).toContain('Save SSO & Mappings');
    expect(container.textContent).toContain('Secret: ****9999');

    // Switch to Workspace C (EMPLOYEE) where fetchCurrentWorkspace rejects after switchAdminWorkspace succeeds
    await clickTab('Workspaces & Plan');
    const wsCP = Array.from(container.querySelectorAll('p')).find(
      (el) => el.textContent?.trim() === 'Workspace C',
    );
    const wsCCard = wsCP?.closest('div')?.parentElement;
    const switchBtn = Array.from(wsCCard?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Switch',
    ) as HTMLButtonElement;

    await act(async () => {
      switchBtn.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Error banner displays cleanly and active Workspace A card is gone
    expect(container.textContent).toContain('Unable to load workspace details.');
    expect(container.textContent).not.toContain('Current Active Workspace');

    // Members tab must NOT leak alice@alpha.sa or Workspace A header
    await clickTab('Members & Roles');
    expect(container.textContent).not.toContain('alice@alpha.sa');
    expect(container.textContent).not.toContain('Workspace A — Members & Roles');
    expect(container.textContent).toContain('Workspace C — Members & Roles');
    expect(container.textContent).toContain('0 members');

    // SSO tab must NOT render Save SSO & Mappings (isOwner === false) or Workspace A SSO data
    await clickTab('SSO & Group Mapping');
    expect(container.textContent).not.toContain('Save SSO & Mappings');
    expect(container.textContent).not.toContain('Secret: ****9999');

    // Settings partition must have reset Settings form fields and hide Save Company Settings
    await clickTab('Workspaces & Plan');
    await clickTab('2. Workspace Settings & Plan');
    const settingsForm = Array.from(container.querySelectorAll('form')).find((f) =>
      f.textContent?.includes('Company Name (EN)'),
    ) as HTMLFormElement;
    const wsNameInput = settingsForm.querySelector('input[type="text"]') as HTMLInputElement;
    expect(wsNameInput.value).toBe('');
    expect(settingsForm.textContent).not.toContain('Workspace A');
    expect(settingsForm.textContent).not.toContain('Save Company Settings');
  });
});
