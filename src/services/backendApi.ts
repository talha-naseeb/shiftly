import { EditableEmployeeProfile, deriveAvatarInitials } from './profileSettingsService';
import { UserRole } from './dashboardOptimizationService';
import { MACQUIRES_PALETTE } from '../theme/colors';
import {
  AuthDiscoveryResult,
  mapMembershipRoleToAppRole,
  MembershipSummary,
  WorkspaceEntitlements,
  WorkspaceListItem,
  WorkspacePlanCode,
  WorkspaceSummary,
  WorkspaceType,
} from './workspaceService';
import {
  notifySessionExpired,
  refreshStoredSessionOutcome,
} from './sessionManager';
import {
  ApprovalItem,
  AttendanceRecord,
  DirectoryEmployee,
  LeaveBalance,
  LeaveType,
  NotificationItem,
  SalarySlip,
  TaskItem,
  WhosOffEntry,
} from '../types/zenhr';

declare const process: {
  env: {
    EXPO_PUBLIC_API_BASE_URL?: string;
  };
};

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || 'http://localhost:4000/api'
).replace(/\/$/, '');

export interface BackendUser {
  id: string;
  employeeId: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  department: string;
  jobTitle: string;
  avatarUrl?: string | null;
  canAccessWebAdmin: boolean;
  branch?: { id: string; name: string; nameAr?: string | null } | null;
  manager?: { firstName: string; lastName: string } | null;
  fullNameAr?: string;
  titleAr?: string | null;
  departmentAr?: string | null;
  nationalId?: string | null;
  iqamaNumber?: string | null;
  avatarInitials?: string;
  avatarPresetId?: string;
  avatarColor?: string;
  createdAt?: string;
  isRemoteAllowed?: boolean;
  mustChangePassword?: boolean;
}

interface BackendLoginResponse {
  accessToken: string;
  refreshToken: string;
  user: BackendUser;
  workspace?: WorkspaceSummary;
  membership?: MembershipSummary;
  entitlements?: WorkspaceEntitlements;
}

export interface ApiAuthSession {
  token: string;
  refreshToken?: string;
  role: UserRole;
  profile: EditableEmployeeProfile;
  branchId?: string;
  isRemoteAllowed: boolean;
  mustChangePassword?: boolean;
  workspace?: WorkspaceSummary;
  membership?: MembershipSummary;
  entitlements?: WorkspaceEntitlements;
}

export class BackendApiError extends Error {
  /** True when the request never reached the server, so the caller may queue the write. */
  readonly offline: boolean;

  constructor(message: string, options: { offline?: boolean } = {}) {
    super(message);
    this.name = 'BackendApiError';
    this.offline = options.offline === true;
  }
}

function toAppRole(role: string): UserRole {
  if (role === 'SUPER_ADMIN') return 'ADMIN';
  if (role === 'HR_ADMIN' || role === 'MANAGER' || role === 'EMPLOYEE') return role;
  return 'EMPLOYEE';
}

function toProfile(user: BackendUser): EditableEmployeeProfile {
  const fullName = user.name || `${user.firstName} ${user.lastName}`;
  const avatarPresetId = ['navy', 'orange', 'indigo', 'bdazzled', 'dark'].includes(
    user.avatarPresetId || '',
  )
    ? (user.avatarPresetId as EditableEmployeeProfile['avatarPresetId'])
    : 'navy';
  return {
    id: user.id,
    firstName: user.firstName,
    firstNameAr: user.fullNameAr?.split(' ')[0] || user.firstName,
    fullName,
    fullNameAr: user.fullNameAr || fullName,
    title: user.jobTitle,
    titleAr: user.titleAr || user.jobTitle,
    department: user.department,
    departmentAr: user.departmentAr || user.department,
    branch: user.branch?.name || 'Unassigned',
    email: user.email,
    phone: user.phone || '',
    manager: user.manager ? `${user.manager.firstName} ${user.manager.lastName}` : '',
    joinDate: user.createdAt ? formatDate(user.createdAt) : '',
    gosiNumber: user.nationalId || user.iqamaNumber || '',
    iban: '',
    avatarInitials: user.avatarInitials || deriveAvatarInitials(fullName),
    avatarPresetId,
    avatarColor: user.avatarColor || MACQUIRES_PALETTE.prussianBlue,
  };
}

function formatDate(value: string | Date): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTime(value: string | Date | null | undefined): string {
  if (!value) return '--:--';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '--:--'
    : date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function mapLeaveType(type: string): LeaveType {
  switch (type) {
    case 'SICK':
    case 'SICK_LEAVE':
      return 'Sick Day off';
    case 'REMOTE_WORK':
      return 'Remote Work';
    case 'UNPAID':
    case 'UNPAID_LEAVE':
      return 'Unpaid Leave';
    default:
      return 'Annual Vacation';
  }
}

interface RawLeaveBalance {
  id: string;
  leaveType: string;
  totalDays: number;
  usedDays: number;
  remainingDays: number;
}

interface RawLeaveRequest {
  id: string;
  type: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  reason?: string | null;
  status: string;
  user?: {
    id?: string;
    employeeId?: string;
    firstName: string;
    lastName: string;
    jobTitle?: string;
    avatarUrl?: string | null;
  };
}

interface RawAttendanceRecord {
  id: string;
  type: 'CHECK_IN' | 'CHECK_OUT';
  timestamp: string;
  dateIso?: string | null;
}

export interface RawTeamAttendance {
  id?: string;
  employeeId?: string;
  fullName?: string;
  department?: string;
  employee?: {
    id?: string;
    firstName?: string;
    lastName?: string;
    jobTitle?: string;
  };
  user?: {
    id?: string;
    employeeId?: string;
    fullName?: string;
    department?: string;
  };
  status?: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  firstCheckInAt?: string | null;
  lastCheckOutAt?: string | null;
}

interface RawDirectoryEmployee {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  department: string;
  avatarUrl: string | null;
  branch: { name: string } | null;
  presenceStatus: 'OFFLINE' | 'PRESENT_ON_SITE' | 'CHECKED_OUT' | 'ON_LEAVE';
}

interface RawWhosOff {
  id: string;
  employee: {
    id?: string;
    firstName: string;
    lastName: string;
    jobTitle?: string;
  };
  leaveType: string;
  startDate: string;
  endDate: string;
  daysCount: number;
}

interface RawPayslip {
  period: string;
  earnings: {
    basicSalarySar: number;
    housingAllowanceSar: number;
    transportAllowanceSar: number;
  };
  deductions: { gosiEmployeeShareSar: number };
  netSalarySar: number;
}

export interface MobileApiData {
  leaveBalances: LeaveBalance[];
  approvals: ApprovalItem[];
  myAttendance: AttendanceRecord[];
  subordinatesAttendance: AttendanceRecord[];
  whosOff: WhosOffEntry[];
  directory: DirectoryEmployee[];
  salarySlips: SalarySlip[];
  notifications?: NotificationItem[];
  unreadNotificationsCount?: number;
  checklist: TaskItem[];
}

interface RawChecklistTask {
  id: string;
  title: string;
  flow: string;
  category: string;
  status: string;
  dueDate: string | null;
}

const CHECKLIST_CATEGORY_LABELS: Record<string, string> = {
  DOCS: 'Documents',
  IT: 'IT Access',
  HR: 'HR',
  FINANCE: 'Finance',
};

export function mapChecklistTasks(rows: RawChecklistTask[]): TaskItem[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    dueDate: row.dueDate ? formatDate(row.dueDate) : 'No due date',
    category:
      row.flow === 'OFFBOARDING'
        ? 'Offboarding'
        : CHECKLIST_CATEGORY_LABELS[row.category] ?? row.category,
    completed: row.status === 'DONE',
  }));
}

interface RawNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: unknown;
  read: boolean;
  createdAt: string;
}

function formatRelativeTime(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function mapBalances(balances: RawLeaveBalance[]): LeaveBalance[] {
  if (!Array.isArray(balances)) return [];
  const colors = [
    MACQUIRES_PALETTE.prussianBlue,
    MACQUIRES_PALETTE.orangePantone,
    MACQUIRES_PALETTE.indigoDye,
    MACQUIRES_PALETTE.bdazzledBlue,
  ];
  return balances.filter(Boolean).map((balance, index) => ({
    id: balance.id || `bal-${index}`,
    title: mapLeaveType(balance.leaveType),
    remaining: balance.remainingDays ?? 0,
    total: balance.totalDays ?? 0,
    unit: 'days',
    accentColor: colors[index % colors.length],
  }));
}

function mapApprovals(requests: RawLeaveRequest[]): ApprovalItem[] {
  if (!Array.isArray(requests)) return [];
  return requests.filter(Boolean).map((request, index) => {
    const employeeName = request.user
      ? `${request.user.firstName ?? ''} ${request.user.lastName ?? ''}`.trim() || 'Employee'
      : 'Employee';
    const leaveType = mapLeaveType(request.type);
    const status = request.status === 'APPROVED'
      ? 'Approved'
      : request.status === 'REJECTED'
        ? 'Rejected'
        : 'Pending';
    return {
      id: request.id || `apr-${index}`,
      employeeName,
      role: request.user?.jobTitle || 'Employee',
      avatarInitials: deriveAvatarInitials(employeeName),
      avatarColor: MACQUIRES_PALETTE.prussianBlue,
      category: 'Time Off',
      headline: `${request.daysCount ?? 1} days`,
      subHeadline: leaveType,
      status,
      stage: status === 'Pending' ? 'PENDING_MANAGER' : status.toUpperCase() as 'APPROVED' | 'REJECTED',
      leaveType,
      startDate: formatDate(request.startDate),
      endDate: formatDate(request.endDate),
      daysCount: request.daysCount ?? 1,
      notes: request.reason || undefined,
      employeeId: request.user?.employeeId,
    };
  });
}

function mapAttendance(records: RawAttendanceRecord[]): AttendanceRecord[] {
  if (!Array.isArray(records)) return [];
  const byDay = new Map<string, RawAttendanceRecord[]>();
  for (const record of records) {
    if (!record) continue;
    const day = record.dateIso || new Date(record.timestamp).toISOString().slice(0, 10);
    const existing = byDay.get(day) || [];
    existing.push(record);
    byDay.set(day, existing);
  }
  return [...byDay.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([day, dayRecords]) => {
    const checkIn = dayRecords.find((record) => record.type === 'CHECK_IN');
    const checkOut = [...dayRecords].reverse().find((record) => record.type === 'CHECK_OUT');
    const start = checkIn ? new Date(checkIn.timestamp).getTime() : 0;
    const end = checkOut ? new Date(checkOut.timestamp).getTime() : start;
    const minutes = checkIn && checkOut ? Math.max(0, Math.round((end - start) / 60000)) : 0;
    const date = new Date(`${day}T00:00:00`);
    return {
      id: checkIn?.id || checkOut?.id || day,
      dayNumber: day.slice(8, 10),
      monthYear: date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      workingHoursLabel: `${Math.floor(minutes / 60)} hours${minutes % 60 ? ` ${minutes % 60} mins` : ''}`,
      status: checkIn && checkOut ? 'Complete' : 'Incomplete',
      shiftInterval: '09:00 AM - 05:00 PM',
      clockIn: formatTime(checkIn?.timestamp),
      clockOut: formatTime(checkOut?.timestamp),
    };
  });
}

export function mapTeamAttendance(records: RawTeamAttendance[]): AttendanceRecord[] {
  if (!Array.isArray(records)) return [];
  return records.filter(Boolean).map((record, index) => {
    const checkIn = record.checkInTime ?? record.firstCheckInAt ?? null;
    const checkOut = record.checkOutTime ?? record.lastCheckOutAt ?? null;
    const employeeName = record.employee
      ? `${record.employee.firstName ?? ''} ${record.employee.lastName ?? ''}`.trim() || 'Employee'
      : record.fullName || record.user?.fullName || 'Employee';
    const employeeRole =
      record.employee?.jobTitle || record.department || record.user?.department || 'Employee';
    const id =
      record.employee?.id ||
      record.id ||
      record.employeeId ||
      record.user?.id ||
      record.user?.employeeId ||
      `team-${index}`;
    const isComplete = record.status === 'COMPLETED_DAY' || Boolean(checkIn && checkOut);
    return {
      id,
      dayNumber: new Date().toLocaleDateString('en-GB', { day: '2-digit' }),
      monthYear: new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      workingHoursLabel: checkIn && checkOut ? 'Complete' : 'Active shift',
      status: isComplete ? 'Complete' : 'Incomplete',
      shiftInterval: '09:00 AM - 05:00 PM',
      clockIn: formatTime(checkIn),
      clockOut: formatTime(checkOut),
      employeeName,
      employeeRole,
    };
  });
}

function mapWhosOff(requests: RawWhosOff[]): WhosOffEntry[] {
  if (!Array.isArray(requests)) return [];
  return requests.filter(Boolean).map((request, index) => {
    const emp = request.employee;
    const employeeName = emp
      ? `${emp.firstName ?? ''} ${emp.lastName ?? ''}`.trim() || 'Employee'
      : 'Employee';
    const type = mapLeaveType(request.leaveType);
    return {
      id: request.id || `${emp?.id || employeeName}-${request.startDate || index}`,
      employeeName,
      role: emp?.jobTitle || 'Employee',
      avatarInitials: deriveAvatarInitials(employeeName),
      avatarColor: MACQUIRES_PALETTE.prussianBlue,
      type: type === 'Remote Work' ? 'Remote Work' : type === 'Sick Day off' ? 'Sick Day off' : 'Annual Vacation',
      durationLabel: `${request.daysCount ?? 1} days`,
      fromDate: formatDate(request.startDate),
      toDate: formatDate(request.endDate),
      department: '—',
    };
  });
}

function mapDirectory(employees: RawDirectoryEmployee[]): DirectoryEmployee[] {
  if (!Array.isArray(employees)) return [];
  return employees.filter(Boolean).map((employee, index) => {
    const fullName = `${employee.firstName ?? ''} ${employee.lastName ?? ''}`.trim() || 'Employee';
    return {
      id: employee.id || `dir-${index}`,
      name: fullName,
      title: employee.jobTitle || 'Employee',
      department: employee.department || '—',
      email: employee.email || '',
      phone: employee.phone || '',
      location: employee.branch?.name || 'Remote',
      status: employee.presenceStatus === 'ON_LEAVE'
        ? 'On Leave'
        : employee.presenceStatus === 'PRESENT_ON_SITE'
          ? 'In Office'
          : 'Remote',
      avatarInitials: deriveAvatarInitials(fullName),
      avatarColor: MACQUIRES_PALETTE.prussianBlue,
    };
  });
}

function mapPayslip(payslip: RawPayslip | null | undefined): SalarySlip | null {
  if (!payslip || !payslip.period) return null;
  const [year, month] = payslip.period.split('-');
  const monthDate = new Date(Number(year), Number(month) - 1, 1);
  return {
    id: `slip-${payslip.period}`,
    monthLabel: monthDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }),
    payDate: formatDate(`${payslip.period}-27`),
    basicSalarySar: payslip.earnings?.basicSalarySar ?? 0,
    housingAllowanceSar: payslip.earnings?.housingAllowanceSar ?? 0,
    transportAllowanceSar: payslip.earnings?.transportAllowanceSar ?? 0,
    overtimeSar: 0,
    gosiDeductionSar: payslip.deductions?.gosiEmployeeShareSar ?? 0,
    netSalarySar: payslip.netSalarySar ?? 0,
    status: 'Paid',
  };
}

export function normalizeNotificationsResponse(res: unknown): {
  notifications: NotificationItem[];
  unreadCount: number;
} {
  const rawList: RawNotification[] = Array.isArray(res)
    ? (res as RawNotification[])
    : Array.isArray((res as { notifications?: RawNotification[] } | null)?.notifications)
      ? (res as { notifications: RawNotification[] }).notifications
      : [];
  const notifications: NotificationItem[] = rawList
    .filter((n): n is RawNotification => Boolean(n && typeof n === 'object'))
    .map((n, index) => ({
      id: n.id || `notif-${index}`,
      title: n.title || 'Notification',
      body: n.body || '',
      timeAgo: formatRelativeTime(n.createdAt),
      read: Boolean(n.read),
    }));
  const explicitUnread = (res as { unreadCount?: number } | null)?.unreadCount;
  const unreadCount =
    typeof explicitUnread === 'number'
      ? explicitUnread
      : notifications.filter((n) => !n.read).length;
  return { notifications, unreadCount };
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const send = async (bearer?: string): Promise<Response> => {
    try {
      return await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          ...options.headers,
        },
      });
    } catch {
      throw new BackendApiError(
        'Unable to reach the Shiftly server. Check your API address and connection.',
        { offline: true },
      );
    }
  };

  const isCredentialRoute =
    path === '/auth/refresh' || path === '/auth/change-password';

  let response = await send(token);

  // A wrong current password on the change-password endpoint is also a 401, so
  // that path must not trigger a token refresh and rotate the session on typo.
  if (response.status === 401 && token && !isCredentialRoute) {
    const outcome = await refreshStoredSessionOutcome();
    if (outcome.status === 'ok') {
      response = await send(outcome.session.token);
    } else if (outcome.status === 'dead') {
      // The server rejected the refresh token: expired beyond recovery,
      // revoked, or deactivated. A transient refresh failure is `unavailable`
      // and must leave the stored session intact for the next attempt.
      notifySessionExpired();
    }
  }

  const body = (await response.json().catch(() => null)) as {
    message?: string | string[];
  } | null;
  if (!response.ok) {
    const message = Array.isArray(body?.message)
      ? body.message.join(', ')
      : body?.message || 'The server could not complete this request.';
    throw new BackendApiError(message);
  }
  return body as T;
}

function mapAuthSessionFromResponse(response: BackendLoginResponse): ApiAuthSession {
  const role = response.membership?.role
    ? mapMembershipRoleToAppRole(response.membership.role)
    : toAppRole(response.user.role);
  return {
    token: response.accessToken,
    refreshToken: response.refreshToken,
    role,
    profile: toProfile(response.user),
    branchId: response.user.branch?.id,
    isRemoteAllowed: Boolean(response.user.isRemoteAllowed),
    mustChangePassword: Boolean(response.user.mustChangePassword),
    workspace: response.workspace,
    membership: response.membership,
    entitlements: response.entitlements,
  };
}

export async function authenticateWithBackend(
  email: string,
  password: string,
): Promise<ApiAuthSession> {
  const response = await request<BackendLoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return mapAuthSessionFromResponse(response);
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
  token: string,
): Promise<{ accessToken: string; refreshToken: string; user: BackendUser }> {
  return request('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  }, token);
}

export async function submitLeaveToBackend(
  token: string,
  payload: {
    type: string;
    startDate: string;
    endDate: string;
    reason: string;
    isHalfDay?: boolean;
    halfDayPeriod?: 'MORNING' | 'AFTERNOON';
    attachmentUrl?: string;
  },
) {
  return request('/leaves/request', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function decideLeaveToBackend(
  token: string,
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  comments?: string,
) {
  return request(`/leaves/${id}/decision`, {
    method: 'PATCH',
    body: JSON.stringify({ decision, comments }),
  }, token);
}

export async function loadMobileApiData(
  token: string,
  role: UserRole,
): Promise<MobileApiData> {
  const canViewTeam = role === 'MANAGER' || role === 'HR_ADMIN' || role === 'ADMIN';
  const [balances, myRequests, history, directory, whosOff, payslip, pending, team, notifRes, checklistRes] = await Promise.all([
    request<RawLeaveBalance[]>('/leaves/balances', {}, token),
    request<RawLeaveRequest[]>('/leaves/my-requests', {}, token),
    request<RawAttendanceRecord[]>('/attendance/my-history?limit=100', {}, token),
    request<RawDirectoryEmployee[]>('/directory', {}, token),
    request<RawWhosOff[]>('/directory/whos-off', {}, token).catch(() => [] as RawWhosOff[]),
    request<RawPayslip>('/payroll/my-payslip', {}, token).catch(() => null),
    canViewTeam
      ? request<RawLeaveRequest[]>('/leaves/pending', {}, token).catch(() => [] as RawLeaveRequest[])
      : Promise.resolve([] as RawLeaveRequest[]),
    canViewTeam
      ? request<RawTeamAttendance[]>('/attendance/team', {}, token).catch(() => [] as RawTeamAttendance[])
      : Promise.resolve([] as RawTeamAttendance[]),
    request<unknown>('/notifications', {}, token).catch(() => ({
      notifications: [],
      unreadCount: 0,
    })),
    request<RawChecklistTask[]>('/employees/checklist', {}, token).catch(
      () => [] as RawChecklistTask[],
    ),
  ]);

  const { notifications, unreadCount } = normalizeNotificationsResponse(notifRes);
  const mappedSlip = mapPayslip(payslip);

  return {
    leaveBalances: mapBalances(balances),
    approvals: [...mapApprovals(pending), ...mapApprovals(myRequests)],
    myAttendance: mapAttendance(history),
    subordinatesAttendance: mapTeamAttendance(team),
    whosOff: mapWhosOff(whosOff),
    directory: mapDirectory(directory),
    salarySlips: mappedSlip ? [mappedSlip] : [],
    notifications,
    unreadNotificationsCount: unreadCount,
    checklist: mapChecklistTasks(checklistRes),
  };
}

export async function fetchBackendNotifications(token: string): Promise<{
  notifications: NotificationItem[];
  unreadCount: number;
}> {
  const res = await request<unknown>('/notifications', {}, token);
  return normalizeNotificationsResponse(res);
}

export async function markNotificationAsRead(
  token: string,
  id: string,
): Promise<{ id: string; read: boolean }> {
  return request(`/notifications/${id}/read`, { method: 'PATCH' }, token);
}

export async function markAllNotificationsAsRead(
  token: string,
): Promise<{ count: number }> {
  return request('/notifications/read-all', { method: 'PATCH' }, token);
}

export async function registerPushDeviceToken(
  token: string,
  pushToken: string,
  platform: 'IOS' | 'ANDROID' | 'WEB' = 'IOS',
): Promise<void> {
  return request('/notifications/device-token', {
    method: 'POST',
    body: JSON.stringify({ token: pushToken, platform }),
  }, token);
}

export async function submitPunchToBackend(
  token: string,
  payload: {
    type: 'CHECK_IN' | 'CHECK_OUT' | 'BREAK_START' | 'BREAK_END' | 'RELOCATION';
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    isMockLocation?: boolean;
    isDeviceRooted?: boolean;
    biometricVerified?: boolean;
    clientTimestamp: string;
    branchId: string;
    wifiBssid?: string;
    bleBeaconDetected?: boolean;
    workMode?: 'OFFICE' | 'REMOTE';
    clientEventId?: string;
    reasonCode?: string;
    deviceId?: string;
    punchSignature?: string;
  },
) {
  return request('/attendance/punch', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export interface EnrolledAttendanceDevice {
  deviceId: string;
  secret: string;
  enrolledAt: string;
}

/** Returns the signing secret once; the backend keeps only a hash and an encrypted copy. */
export async function registerAttendanceDevice(
  token: string,
  platform: 'IOS' | 'ANDROID' | 'WEB',
  deviceId?: string,
): Promise<EnrolledAttendanceDevice> {
  return request('/attendance/devices/register', {
    method: 'POST',
    body: JSON.stringify({ platform, deviceId }),
  }, token);
}

export interface OfflinePunchSyncResult {
  accepted: number;
  rejected: number;
  results: Array<{
    queueId: string;
    status: 'ACCEPTED' | 'REJECTED';
    reason?: string;
    recordId?: string;
  }>;
}

export async function syncOfflinePunches(
  token: string,
  punches: Record<string, unknown>[],
): Promise<OfflinePunchSyncResult> {
  return request('/attendance/offline-sync', {
    method: 'POST',
    body: JSON.stringify({ punches }),
  }, token);
}

export async function fetchTodayAttendance(token: string) {
  return request('/attendance/today', { method: 'GET' }, token);
}

export type MobileClaimCategory = 'MEDICAL' | 'INSURANCE' | 'PETROL' | 'WIFI';
export type MobileDocumentType =
  | 'NATIONAL_ID_IQAMA'
  | 'PASSPORT'
  | 'MEDICAL_INSURANCE'
  | 'EMPLOYMENT_CONTRACT';

export interface MobileClaimSubmissionInput {
  category: MobileClaimCategory;
  period?: string;
  amountSar: number;
  description: string;
  receiptUrl: string;
  receiptFileName?: string;
  isPrivateMedical?: boolean;
  requestCapException?: boolean;
}

export function validateMobileClaimSubmission(
  input: MobileClaimSubmissionInput,
  monthlyRemainingSar: number,
): {
  valid: boolean;
  error?: string;
  routesDirectlyToHr: boolean;
  exceedsCap: boolean;
} {
  if (!input.receiptUrl || !input.receiptUrl.trim()) {
    return {
      valid: false,
      error: 'A supporting receipt or medical bill attachment is required.',
      routesDirectlyToHr: false,
      exceedsCap: false,
    };
  }
  if (!input.amountSar || input.amountSar <= 0) {
    return {
      valid: false,
      error: 'Claim amount must be greater than zero.',
      routesDirectlyToHr: false,
      exceedsCap: false,
    };
  }
  const exceedsCap = input.amountSar > monthlyRemainingSar;
  if (exceedsCap && !input.requestCapException) {
    return {
      valid: false,
      error: `Claim amount (${input.amountSar} SAR) exceeds remaining monthly policy cap (${monthlyRemainingSar} SAR).`,
      routesDirectlyToHr: false,
      exceedsCap: true,
    };
  }

  const isMedicalOrInsurance =
    input.category === 'MEDICAL' || input.category === 'INSURANCE';
  const routesDirectlyToHr = Boolean(
    isMedicalOrInsurance && input.isPrivateMedical,
  );

  return {
    valid: true,
    routesDirectlyToHr,
    exceedsCap,
  };
}

export async function fetchClaimPoliciesFromBackend(
  token: string,
  period?: string,
) {
  const qs = period ? `?period=${encodeURIComponent(period)}` : '';
  return request(`/claims/policies${qs}`, { method: 'GET' }, token);
}

export async function submitClaimToBackend(
  token: string,
  payload: MobileClaimSubmissionInput,
) {
  return request(
    '/claims',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function fetchMyClaimsFromBackend(token: string) {
  return request('/claims/my', { method: 'GET' }, token);
}

export async function decideClaimToBackend(
  token: string,
  claimId: string,
  decision: 'APPROVED' | 'REJECTED',
  comments?: string,
) {
  return request(
    `/claims/${claimId}/decision`,
    {
      method: 'PATCH',
      body: JSON.stringify({ decision, comments }),
    },
    token,
  );
}

export async function uploadDocumentToVault(
  token: string,
  payload: {
    documentType: MobileDocumentType;
    title: string;
    documentNumber?: string;
    fileUrl: string;
    fileName?: string;
    issuedDateIso?: string;
    expiryDateIso?: string;
  },
) {
  return request(
    '/documents',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function fetchMyDocumentsFromVault(token: string) {
  return request('/documents/my', { method: 'GET' }, token);
}

// ── Phase 13: Multi-Tenant Workspaces ──────────────────────────────────────

export async function discoverWorkspaceAuth(email: string): Promise<AuthDiscoveryResult> {
  return request<AuthDiscoveryResult>('/auth/discover', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
}

export async function fetchMyWorkspacesFromBackend(
  token: string,
): Promise<WorkspaceListItem[]> {
  return request<WorkspaceListItem[]>('/workspaces', { method: 'GET' }, token);
}

export async function createWorkspaceInBackend(
  token: string,
  payload: {
    type: WorkspaceType;
    name: string;
    nameAr?: string;
    country?: string;
    timezone?: string;
    currency?: string;
    planCode?: WorkspacePlanCode;
  },
): Promise<{
  workspace: WorkspaceSummary;
  membership: MembershipSummary;
  entitlements: WorkspaceEntitlements;
}> {
  return request('/workspaces', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function switchWorkspaceInBackend(
  token: string,
  workspaceId: string,
): Promise<ApiAuthSession> {
  const response = await request<BackendLoginResponse>(
    `/workspaces/${encodeURIComponent(workspaceId)}/switch`,
    { method: 'POST' },
    token,
  );
  return mapAuthSessionFromResponse(response);
}

export async function convertWorkspaceToBusinessInBackend(
  token: string,
  workspaceId: string,
  payload: {
    name: string;
    planCode?: WorkspacePlanCode;
    seatsPurchased?: number;
  },
): Promise<{
  workspace: WorkspaceSummary;
  entitlements: WorkspaceEntitlements;
}> {
  return request(
    `/workspaces/${encodeURIComponent(workspaceId)}/convert-business`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export async function acceptWorkspaceInviteInBackend(
  token: string,
  inviteToken: string,
): Promise<{
  workspace: WorkspaceSummary;
  membership: MembershipSummary;
}> {
  return request(
    '/workspaces/invites/accept',
    {
      method: 'POST',
      body: JSON.stringify({ token: inviteToken.trim() }),
    },
    token,
  );
}

// ---------------------------------------------------------------------------
// Phase G — Performance Management (goals, cycles, my evaluation, 360 asks)
// ---------------------------------------------------------------------------

export type PerformanceCycleStatus =
  | 'DRAFT'
  | 'SELF_REVIEW'
  | 'MANAGER_REVIEW'
  | 'CALIBRATION'
  | 'RELEASED'
  | 'CLOSED';

export interface PerformanceCycleSummary {
  id: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  status: PerformanceCycleStatus;
  participantCount?: number;
}

export interface MyPerformanceEvaluation {
  id: string;
  cycleId: string;
  userId: string;
  selfRating: number | null;
  selfComments: string | null;
  selfSubmittedAt: string | null;
  // Present only once the cycle is RELEASED (the backend omits them before).
  managerRating?: number | null;
  managerComments?: string | null;
  finalRating?: number | null;
  finalComments?: string | null;
  resultsReleased: boolean;
}

export interface PerformanceGoalItem {
  id: string;
  level: 'COMPANY' | 'TEAM' | 'INDIVIDUAL';
  title: string;
  description: string | null;
  target: string | null;
  targetValue: number | null;
  currentValue: number | null;
  unit: string | null;
  weight: number;
  period: string;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  ownerUserId?: string | null;
  department: string | null;
}

export interface MyFeedbackRequest {
  id: string;
  cycleId: string;
  status: 'REQUESTED' | 'SUBMITTED';
  rating: number | null;
  comments: string | null;
  subject?: { id: string; fullName: string } | null;
  cycle?: { id: string; name: string; status: PerformanceCycleStatus } | null;
}

export async function fetchPerformanceCyclesFromBackend(token: string) {
  return request<PerformanceCycleSummary[]>('/performance/cycles', { method: 'GET' }, token);
}

export async function fetchMyEvaluationsFromBackend(token: string, cycleId: string) {
  return request<MyPerformanceEvaluation[]>(
    `/performance/cycles/${cycleId}/evaluations`,
    { method: 'GET' },
    token,
  );
}

export async function submitSelfEvaluationToBackend(
  token: string,
  cycleId: string,
  payload: { rating: number; comments?: string },
) {
  return request<MyPerformanceEvaluation>(
    `/performance/cycles/${cycleId}/evaluations/self`,
    { method: 'PUT', body: JSON.stringify(payload) },
    token,
  );
}

export async function fetchPerformanceGoalsFromBackend(token: string) {
  return request<PerformanceGoalItem[]>('/performance/goals', { method: 'GET' }, token);
}

export async function createPerformanceGoalInBackend(
  token: string,
  payload: {
    level: 'COMPANY' | 'TEAM' | 'INDIVIDUAL';
    title: string;
    period: string;
    ownerUserId?: string;
    targetValue?: number;
  },
) {
  return request<PerformanceGoalItem>(
    '/performance/goals',
    { method: 'POST', body: JSON.stringify(payload) },
    token,
  );
}

export async function updatePerformanceGoalProgressInBackend(
  token: string,
  goalId: string,
  payload: { currentValue?: number; status?: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' },
) {
  return request<PerformanceGoalItem>(
    `/performance/goals/${goalId}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    token,
  );
}

export async function fetchMyFeedbackRequestsFromBackend(token: string) {
  return request<MyFeedbackRequest[]>(
    '/performance/feedback/my-requests',
    { method: 'GET' },
    token,
  );
}

export async function submitFeedbackToBackend(
  token: string,
  feedbackId: string,
  payload: { rating: number; comments?: string },
) {
  return request<MyFeedbackRequest>(
    `/performance/feedback/${feedbackId}/submit`,
    { method: 'PUT', body: JSON.stringify(payload) },
    token,
  );
}

