import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Eye,
  KeyRound,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import type { AdminBranch, AdminEmployee } from '../data/mockAdminData';
import { fetchEmployees, getEmployeePendingApprovals, resetEmployeePassword } from '../api/employeesApi';
import type { EmployeeListQuery } from '../api/employeesApi';
import { mapEmployee } from '../api/client';
import { employeeStatusLabel } from '../services/employeeForm';
import { EmployeeFormDrawer } from './EmployeeFormDrawer';
import { EmploymentChangeDrawer } from './EmploymentChangeDrawer';
import { DeactivateEmployeeDialog } from './DeactivateEmployeeDialog';
import { useToast } from './ui/ToastProvider';
import { TemporaryPasswordModal } from './TemporaryPasswordModal';
import {
  addChecklistTask,
  ChecklistTask,
  getEmployeeChecklist,
  toggleChecklistTask,
} from '../api/copilotApi';
import { PageHeader } from './ui/PageHeader';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Badge, type BadgeTone } from './ui/Badge';
import { ModalShell } from './ui/ModalShell';
import { DrawerShell } from './ui/DrawerShell';
import { EmptyState, StateNotice } from './ui/StateNotice';
import { inputClassName, selectClassName } from './ui/FormControls';
import { cn } from './ui/cn';

interface EmployeesViewProps {
  isArabic: boolean;
  branches: AdminBranch[];
  managers: AdminEmployee[];
  onChanged: () => Promise<void>;
}

interface QueryState {
  search: string;
  department: string;
  branchId: string;
  status: 'ACTIVE' | 'INACTIVE' | 'ALL';
  sort: 'employeeId' | 'name' | 'department' | 'status';
  direction: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

type DrawerKind = 'create' | 'edit' | 'change' | 'deactivate' | 'profile' | null;

type TemporaryCredential = { name: string; password: string } | null;

const PAGE_SIZES = [10, 25, 50, 100];

const ROW_ACTION_CLASS =
  'min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  isArabic,
  branches,
  managers,
  onChanged,
}) => {
  const [query, setQuery] = useState<QueryState>({
    search: '',
    department: '',
    branchId: '',
    status: 'ACTIVE',
    sort: 'employeeId',
    direction: 'asc',
    page: 1,
    pageSize: 25,
  });
  const [searchInput, setSearchInput] = useState('');
  const [rows, setRows] = useState<AdminEmployee[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selected, setSelected] = useState<AdminEmployee | null>(null);
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [pendingRowId, setPendingRowId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<{
    employee: AdminEmployee;
    top: number;
    left: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    const handleClose = () => setOpenMenu(null);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [openMenu]);

  const toggleRowMenu = (
    event: React.MouseEvent<HTMLButtonElement>,
    employee: AdminEmployee,
  ) => {
    event.stopPropagation();
    if (openMenu?.employee.id === employee.id) {
      setOpenMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const menuHeight = 276;
    const openUp = rect.bottom + menuHeight + 12 > window.innerHeight;
    const top = openUp
      ? Math.max(8, rect.top - menuHeight - 6)
      : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);
    const rawLeft = isArabic ? rect.left : rect.right - menuWidth;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rawLeft));
    setOpenMenu({ employee, top, left });
  };
  const [temporaryPassword, setTemporaryPassword] = useState<TemporaryCredential>(null);
  const [pendingApprovals, setPendingApprovals] = useState<number | null>(null);
  const [checklistTarget, setChecklistTarget] = useState<AdminEmployee | null>(null);
  const [checklistTasks, setChecklistTasks] = useState<ChecklistTask[]>([]);
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [checklistLoading, setChecklistLoading] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskFlow, setNewTaskFlow] = useState<'ONBOARDING' | 'OFFBOARDING'>('ONBOARDING');
  const [addingChecklistTask, setAddingChecklistTask] = useState(false);
  // Guards against a slow count landing after the dialog closed or moved on.
  const pendingApprovalsRequest = useRef(0);
  const checklistRequestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setQuery((current) =>
        current.search === next ? current : { ...current, search: next, page: 1 },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const params: EmployeeListQuery = {
      status: query.status,
      sort: query.sort,
      direction: query.direction,
      page: query.page,
      pageSize: query.pageSize,
    };
    if (query.search) params.search = query.search;
    if (query.department) params.department = query.department;
    if (query.branchId) params.branchId = query.branchId;

    setLoading(true);
    setError(null);
    fetchEmployees(params)
      .then((page) => {
        if (!active) return;
        setRows(page.items.map(mapEmployee));
        setTotal(page.total);
        const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
        if (query.page > pages) {
          setQuery((current) => ({ ...current, page: pages }));
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setError(
          cause instanceof Error
            ? cause.message
            : isArabic
              ? 'تعذر تحميل قائمة الموظفين.'
              : 'Unable to load the employee list.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, reloadToken, isArabic]);

  const refresh = useCallback(async () => {
    setReloadToken((token) => token + 1);
    try {
      await onChanged();
    } catch {
      // The shell surfaces portal load failures through its own banner.
    }
  }, [onChanged]);

  const updateQuery = (patch: Partial<QueryState>) => {
    setQuery((current) => ({ ...current, ...patch, page: 1 }));
  };

  const closeOverlay = () => {
    pendingApprovalsRequest.current += 1;
    setPendingApprovals(null);
    setDrawer(null);
    setSelected(null);
  };

  /**
   * Deactivation warns when the manager still owns approvals. The count is
   * advisory: a failed lookup leaves it unknown and never blocks the dialog.
   */
  const openStatusDialog = async (employee: AdminEmployee) => {
    const request = pendingApprovalsRequest.current + 1;
    pendingApprovalsRequest.current = request;
    setSelected(employee);
    setPendingApprovals(null);
    setDrawer('deactivate');
    if (employee.status === 'INACTIVE') return;

    try {
      const result = await getEmployeePendingApprovals(employee.id);
      if (request === pendingApprovalsRequest.current) {
        setPendingApprovals(result.pendingApprovals);
      }
    } catch {
      // The dialog still opens; the operator simply sees no count.
    }
  };

  const afterMutation = async () => {
    closeOverlay();
    await refresh();
  };

  const openChecklist = async (employee: AdminEmployee) => {
    const seq = ++checklistRequestSeqRef.current;
    setChecklistTarget(employee);
    setChecklistTasks([]);
    setNewTaskTitle('');
    setNewTaskFlow('ONBOARDING');
    setChecklistError(null);
    setChecklistLoading(true);
    setAddingChecklistTask(false);
    try {
      const tasks = await getEmployeeChecklist(employee.id);
      if (checklistRequestSeqRef.current !== seq) return;
      setChecklistTasks((prev) => {
        if (prev.length === 0) return tasks;
        const prevById = new Map(prev.map((t) => [t.id, t]));
        const serverIds = new Set(tasks.map((t) => t.id));
        return [
          ...tasks.map((t) => prevById.get(t.id) ?? t),
          ...prev.filter((t) => !serverIds.has(t.id)),
        ];
      });
    } catch (err: any) {
      if (checklistRequestSeqRef.current !== seq) return;
      setChecklistError(err?.message || 'Failed to load checklist.');
    } finally {
      if (checklistRequestSeqRef.current === seq) {
        setChecklistLoading(false);
      }
    }
  };

  const handleResetPassword = async (employee: AdminEmployee) => {
    setPendingRowId(employee.id);
    try {
      const result = await resetEmployeePassword(employee.id);
      setTemporaryPassword({ name: employee.name, password: result.temporaryPassword });
      await refresh();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : isArabic
            ? 'تعذر إعادة تعيين كلمة المرور.'
            : 'Unable to reset the password.',
      );
    } finally {
      setPendingRowId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const departments: string[] = [];
  rows.forEach((row) => {
    if (!departments.includes(row.department)) departments.push(row.department);
  });
  if (query.department && !departments.includes(query.department)) {
    departments.push(query.department);
  }
  departments.sort((left, right) => left.localeCompare(right));

  const isMutating = (employee: AdminEmployee) => pendingRowId === employee.id;

  const closeChecklist = useCallback(() => {
    checklistRequestSeqRef.current += 1;
    setChecklistTarget(null);
    setChecklistTasks([]);
    setNewTaskTitle('');
    setNewTaskFlow('ONBOARDING');
    setChecklistError(null);
    setChecklistLoading(false);
    setAddingChecklistTask(false);
  }, []);

  const roleBadgeTone = (role: AdminEmployee['role']): BadgeTone =>
    role === 'SUPER_ADMIN'
      ? 'warning'
      : role === 'HR_ADMIN'
        ? 'brand'
        : role === 'MANAGER'
          ? 'info'
          : 'neutral';

  const statusBadgeTone = (employee: AdminEmployee): BadgeTone =>
    employee.status === 'ACTIVE'
      ? 'success'
      : employee.status === 'REMOTE'
        ? 'info'
        : 'danger';

  return (
    <div className="space-y-6">
      <PageHeader
        title={isArabic ? 'إدارة الموظفين ودورة الحياة' : 'Employee management'}
        subtitle={
          isArabic
            ? 'بيانات حقيقية من الخادم مع ترقيم صفحات، تعديل الملف، وتغييرات التوظيف المسجلة.'
            : 'Server-paginated records with profile editing and audited lifecycle changes.'
        }
        actions={
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setSelected(null);
              setDrawer('create');
            }}
          >
            <Plus size={16} aria-hidden="true" />
            <span>{isArabic ? 'إضافة موظف' : 'Onboard employee'}</span>
          </Button>
        }
      />

      <Card padding="sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="relative w-full xl:w-72 shrink-0">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={
                isArabic ? 'ابحث بالاسم أو الرقم أو المسمى…' : 'Search name, ID, email or title…'
              }
              aria-label={isArabic ? 'البحث في الموظفين' : 'Search employees'}
              className={cn(inputClassName, 'ps-9')}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 flex-1">
            <select
              value={query.department}
              onChange={(event) => updateQuery({ department: event.target.value })}
              aria-label={isArabic ? 'تصفية حسب القسم' : 'Filter by department'}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="">{isArabic ? 'جميع الأقسام' : 'All departments'}</option>
              {departments.map((department) => (
                <option key={department} value={department}>
                  {department}
                </option>
              ))}
            </select>

            <select
              value={query.branchId}
              onChange={(event) => updateQuery({ branchId: event.target.value })}
              aria-label={isArabic ? 'تصفية حسب الفرع' : 'Filter by branch'}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="">{isArabic ? 'جميع الفروع' : 'All branches'}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {isArabic ? branch.nameAr : branch.name}
                </option>
              ))}
            </select>

            <select
              value={query.status}
              onChange={(event) =>
                updateQuery({ status: event.target.value as QueryState['status'] })
              }
              aria-label={isArabic ? 'تصفية حسب الحالة' : 'Filter by status'}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="ACTIVE">{isArabic ? 'النشطون' : 'Active'}</option>
              <option value="INACTIVE">{isArabic ? 'غير النشطين' : 'Inactive'}</option>
              <option value="ALL">{isArabic ? 'جميع الحالات' : 'All statuses'}</option>
            </select>

            <select
              value={query.sort}
              onChange={(event) =>
                updateQuery({ sort: event.target.value as QueryState['sort'] })
              }
              aria-label={isArabic ? 'ترتيب حسب' : 'Sort by'}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="employeeId">{isArabic ? 'الرقم الوظيفي' : 'Employee ID'}</option>
              <option value="name">{isArabic ? 'الاسم' : 'Name'}</option>
              <option value="department">{isArabic ? 'القسم' : 'Department'}</option>
              <option value="status">{isArabic ? 'الحالة' : 'Status'}</option>
            </select>

            <select
              value={query.direction}
              onChange={(event) =>
                updateQuery({ direction: event.target.value as QueryState['direction'] })
              }
              aria-label={isArabic ? 'اتجاه الترتيب' : 'Sort direction'}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="asc">{isArabic ? 'تصاعدي' : 'Ascending'}</option>
              <option value="desc">{isArabic ? 'تنازلي' : 'Descending'}</option>
            </select>

            <select
              value={query.pageSize}
              onChange={(event) => updateQuery({ pageSize: Number(event.target.value) })}
              aria-label={isArabic ? 'عدد الصفوف لكل صفحة' : 'Rows per page'}
              className={cn(selectClassName, 'w-full tabular-nums')}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} / {isArabic ? 'صفحة' : 'page'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {error && (
        <StateNotice
          tone="error"
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReloadToken((token) => token + 1)}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{isArabic ? 'إعادة المحاولة' : 'Retry'}</span>
            </Button>
          }
        >
          {error}
        </StateNotice>
      )}

      <Card className="p-4 sm:p-6">
        {/* Mobile Responsive Employee Cards (< md) */}
        <div
          className={cn(
            'md:hidden space-y-3 transition-opacity',
            loading && rows.length > 0 && 'opacity-60',
          )}
        >
          {loading &&
            rows.length === 0 &&
            Array.from({ length: 3 }).map((_, index) => (
              <div
                key={`mobile-emp-skel-${index}`}
                className="h-28 rounded-xl bg-surface-subtle motion-safe:animate-pulse"
              />
            ))}

          {!loading && !error && rows.length === 0 && (
            <EmptyState
              icon={<Users size={20} aria-hidden="true" />}
              title={isArabic ? 'لا يوجد موظفون مطابقون' : 'No employees match these filters'}
              description={
                isArabic
                  ? 'جرّب مسح البحث أو تغيير الحالة.'
                  : 'Try clearing the search or changing the status filter.'
              }
            />
          )}

          {rows.map((employee) => (
            <div
              key={`mobile-emp-${employee.id}`}
              className="p-4 rounded-xl bg-surface-subtle/60 border border-line space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-primary truncate">
                    {employee.name}
                  </p>
                  <p className="text-xs text-ink-secondary truncate tabular-nums">
                    {employee.employeeId} • {employee.email}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {employee.jobTitle} ({employee.department})
                  </p>
                </div>
                <Badge tone={statusBadgeTone(employee)} className="flex-shrink-0">
                  {employeeStatusLabel(employee, isArabic)}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={roleBadgeTone(employee.role)}>{employee.role}</Badge>
                  <span className="text-ink-muted">{employee.branchName}</span>
                </div>
                <span className="font-bold text-ink-primary tabular-nums">
                  {employee.netSalarySar.toLocaleString()} SAR
                </span>
              </div>

              <div className="pt-2.5 border-t border-line flex flex-wrap items-center justify-end gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelected(employee);
                    setDrawer('edit');
                  }}
                >
                  <Pencil size={13} aria-hidden="true" />
                  <span>{isArabic ? 'تعديل' : 'Edit'}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelected(employee);
                    setDrawer('change');
                  }}
                >
                  <ArrowRightLeft size={13} aria-hidden="true" />
                  <span>{isArabic ? 'التوظيف' : 'Change'}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void openChecklist(employee)}
                  aria-label={isArabic ? `قائمة مهام ${employee.name}` : `Checklist for ${employee.name}`}
                >
                  <ClipboardCheck size={13} aria-hidden="true" />
                  <span>{isArabic ? 'المهام' : 'Checklist'}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleResetPassword(employee)}
                  disabled={isMutating(employee)}
                  aria-label={
                    isArabic
                      ? `إعادة تعيين كلمة مرور ${employee.name}`
                      : `Reset password for ${employee.name}`
                  }
                  className="px-2.5"
                >
                  <KeyRound size={14} aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void openStatusDialog(employee)}
                  aria-label={
                    employee.status === 'INACTIVE'
                      ? isArabic
                        ? `إعادة تنشيط ${employee.name}`
                        : `Reactivate ${employee.name}`
                      : isArabic
                        ? `إلغاء تنشيط ${employee.name}`
                        : `Deactivate ${employee.name}`
                  }
                  className={cn(
                    'px-2.5',
                    employee.status === 'INACTIVE'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300',
                  )}
                >
                  {employee.status === 'INACTIVE' ? (
                    <UserCheck size={14} aria-hidden="true" />
                  ) : (
                    <UserX size={14} aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Structured Table (md+) */}
        <div
          className={cn(
            'hidden md:block overflow-x-auto transition-opacity',
            loading && rows.length > 0 && 'opacity-60',
          )}
        >
          <table className="w-full min-w-[960px] border-collapse text-start text-xs sm:text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface-subtle text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <th className="px-4 py-3.5">{isArabic ? 'الموظف' : 'Employee'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'القسم' : 'Department'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'الفرع' : 'Branch'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'الصلاحية' : 'Role'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'الحالة' : 'Status'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'عن بُعد' : 'Remote'}</th>
                <th className="px-4 py-3.5">{isArabic ? 'الصافي (ر.س)' : 'Net (SAR)'}</th>
                <th className="px-4 py-3.5 text-end">
                  {isArabic ? 'إجراءات' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-ink-primary">
              {loading && rows.length === 0 &&
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} className="motion-safe:animate-pulse">
                    <td className="px-4 py-4" colSpan={8}>
                      <div className="h-3 w-full rounded bg-surface-subtle" />
                    </td>
                  </tr>
                ))}

              {!loading && !error && rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10">
                    <EmptyState
                      icon={<Users size={20} aria-hidden="true" />}
                      title={isArabic ? 'لا يوجد موظفون مطابقون' : 'No employees match these filters'}
                      description={
                        isArabic
                          ? 'جرّب مسح البحث أو تغيير الحالة.'
                          : 'Try clearing the search or changing the status filter.'
                      }
                    />
                  </td>
                </tr>
              )}

              {rows.map((employee) => (
                <tr
                  key={employee.id}
                  onClick={() => {
                    setSelected(employee);
                    setDrawer('profile');
                  }}
                  className="cursor-pointer transition-colors hover:bg-surface-subtle/60"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex flex-col">
                      <span className="font-semibold text-ink-primary">
                        {employee.name}
                      </span>
                      <span className="text-xs text-ink-secondary tabular-nums">
                        {employee.employeeId} • {employee.email}
                      </span>
                      <span className="text-xs text-ink-muted">
                        {employee.jobTitle}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 font-medium text-ink-secondary">
                    {employee.department}
                  </td>
                  <td className="px-4 py-3.5 text-ink-secondary">
                    {employee.branchName}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge tone={roleBadgeTone(employee.role)}>{employee.role}</Badge>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge tone={statusBadgeTone(employee)}>
                      {employeeStatusLabel(employee, isArabic)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge tone={employee.isRemoteAllowed ? 'info' : 'neutral'}>
                      {employee.isRemoteAllowed
                        ? isArabic
                          ? 'مسموح'
                          : 'Allowed'
                        : isArabic
                          ? 'غير مسموح'
                          : 'Not allowed'}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="block font-semibold text-ink-primary tabular-nums">
                      {employee.netSalarySar.toLocaleString()}
                    </span>
                    <span className="text-xs text-ink-muted tabular-nums">
                      {isArabic ? 'أساسي' : 'Basic'} {employee.basicSalarySar.toLocaleString()}
                    </span>
                  </td>
                  <td
                    className="px-4 py-3.5 text-end"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end">
                      <button
                        type="button"
                        onClick={(event) => toggleRowMenu(event, employee)}
                        aria-haspopup="menu"
                        aria-expanded={openMenu?.employee.id === employee.id}
                        aria-label={
                          isArabic
                            ? `إجراءات ${employee.name}`
                            : `Actions for ${employee.name}`
                        }
                        title={isArabic ? 'الإجراءات' : 'Actions'}
                        className={cn(
                          ROW_ACTION_CLASS,
                          openMenu?.employee.id === employee.id &&
                            'bg-surface-subtle text-ink-primary',
                        )}
                      >
                        <MoreVertical size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {openMenu && (
          <div
            ref={menuRef}
            role="menu"
            style={{ top: openMenu.top, left: openMenu.left }}
            className="fixed z-50 w-56 rounded-xl border border-line bg-surface-card p-1.5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                setSelected(target);
                setDrawer('profile');
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-subtle"
            >
              <Eye size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <span>{isArabic ? 'عرض الملف' : 'View profile'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                setSelected(target);
                setDrawer('edit');
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-subtle"
            >
              <Pencil size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <span>{isArabic ? 'تعديل الملف' : 'Edit profile'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                setSelected(target);
                setDrawer('change');
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-subtle"
            >
              <ArrowRightLeft size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <span>{isArabic ? 'تغيير التوظيف' : 'Employment change'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              title={isArabic ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
              disabled={isMutating(openMenu.employee)}
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                void handleResetPassword(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <span>{isArabic ? 'إعادة تعيين كلمة المرور' : 'Reset password'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              title={isArabic ? 'قائمة المهام' : 'Onboarding / Offboarding Checklist'}
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                void openChecklist(target);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-subtle"
            >
              <ClipboardCheck size={14} className="shrink-0 text-ink-muted" aria-hidden="true" />
              <span>{isArabic ? 'قائمة المهام' : 'Onboarding / Offboarding'}</span>
            </button>
            <div className="my-1 border-t border-line" role="separator" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = openMenu.employee;
                setOpenMenu(null);
                void openStatusDialog(target);
              }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold transition-colors',
                openMenu.employee.status === 'INACTIVE'
                  ? 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10'
                  : 'text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10',
              )}
            >
              {openMenu.employee.status === 'INACTIVE' ? (
                <UserCheck size={14} className="shrink-0" aria-hidden="true" />
              ) : (
                <UserX size={14} className="shrink-0" aria-hidden="true" />
              )}
              <span>
                {openMenu.employee.status === 'INACTIVE'
                  ? isArabic
                    ? 'إعادة التنشيط'
                    : 'Reactivate'
                  : isArabic
                    ? 'إلغاء التنشيط'
                    : 'Deactivate'}
              </span>
            </button>
          </div>
        )}

        <div className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-line pt-4 text-xs text-ink-secondary sm:flex-row">
          <span className="tabular-nums">
            {isArabic
              ? `${total} موظف • الصفحة ${query.page} من ${totalPages}`
              : `${total} employees • Page ${query.page} of ${totalPages}`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setQuery((current) => ({ ...current, page: current.page - 1 }))}
              disabled={loading || query.page <= 1}
            >
              <ChevronLeft size={14} aria-hidden="true" className="rtl:rotate-180" />
              <span>{isArabic ? 'السابق' : 'Previous'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setQuery((current) => ({ ...current, page: current.page + 1 }))}
              disabled={loading || query.page >= totalPages}
            >
              <span>{isArabic ? 'التالي' : 'Next'}</span>
              <ChevronRight size={14} aria-hidden="true" className="rtl:rotate-180" />
            </Button>
          </div>
        </div>
      </Card>

      {drawer === 'create' && (
        <EmployeeFormDrawer
          mode="create"
          branches={branches}
          managers={managers}
          isArabic={isArabic}
          onClose={closeOverlay}
          onSaved={async (password, name) => {
            closeOverlay();
            if (password) {
              setTemporaryPassword({ name: name ?? 'New employee', password });
            }
            await refresh();
          }}
        />
      )}

      {drawer === 'profile' && selected && (
        <DrawerShell
          open={true}
          onClose={closeOverlay}
          widthClass="max-w-xl"
          closeLabel={isArabic ? 'إغلاق الملف' : 'Close profile'}
          title={
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-500" aria-hidden="true" />
              <span>{selected.name}</span>
            </span>
          }
          subtitle={`${selected.jobTitle} • ${selected.employeeId}`}
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="md" onClick={closeOverlay}>
                {isArabic ? 'إغلاق' : 'Close'}
              </Button>
              <Button variant="primary" size="md" onClick={() => setDrawer('edit')}>
                <Pencil size={14} aria-hidden="true" />
                {isArabic ? 'تعديل الملف' : 'Edit profile'}
              </Button>
            </div>
          }
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={roleBadgeTone(selected.role)}>{selected.role}</Badge>
              <Badge tone={statusBadgeTone(selected)}>
                {employeeStatusLabel(selected, isArabic)}
              </Badge>
              <Badge tone={selected.isRemoteAllowed ? 'info' : 'neutral'}>
                {selected.isRemoteAllowed
                  ? isArabic
                    ? 'العمل عن بُعد مسموح'
                    : 'Remote allowed'
                  : isArabic
                    ? 'العمل عن بُعد غير مسموح'
                    : 'Remote not allowed'}
              </Badge>
            </div>

            {(
              [
                {
                  title: isArabic ? 'بيانات العمل' : 'Work details',
                  rows: [
                    [isArabic ? 'الرقم الوظيفي' : 'Employee ID', selected.employeeId],
                    [isArabic ? 'البريد الإلكتروني' : 'Email', selected.email],
                    [isArabic ? 'الهاتف' : 'Phone', selected.phone],
                    [isArabic ? 'المسمى الوظيفي' : 'Job title', selected.jobTitle],
                    [isArabic ? 'القسم' : 'Department', selected.department],
                    [isArabic ? 'الفرع' : 'Branch', selected.branchName],
                    [
                      isArabic ? 'المدير المباشر' : 'Reporting manager',
                      selected.managerName ?? '—',
                    ],
                  ],
                },
                {
                  title: isArabic ? 'الهوية' : 'Identity',
                  rows: [
                    [
                      isArabic ? 'الجنسية' : 'Nationality',
                      selected.isSaudi
                        ? isArabic
                          ? 'سعودي'
                          : 'Saudi citizen'
                        : isArabic
                          ? 'غير سعودي'
                          : 'Non-Saudi',
                    ],
                    [
                      selected.isSaudi
                        ? isArabic
                          ? 'رقم الهوية الوطنية'
                          : 'National ID'
                        : isArabic
                          ? 'رقم الإقامة'
                          : 'Iqama number',
                      selected.nationalOrIqamaId,
                    ],
                  ],
                },
                {
                  title: isArabic ? 'الراتب (ر.س)' : 'Salary (SAR)',
                  rows: [
                    [
                      isArabic ? 'الراتب الأساسي' : 'Basic salary',
                      selected.basicSalarySar.toLocaleString(),
                    ],
                    [
                      isArabic ? 'بدل السكن' : 'Housing allowance',
                      selected.housingAllowanceSar.toLocaleString(),
                    ],
                    [
                      isArabic ? 'بدل النقل' : 'Transport allowance',
                      selected.transportAllowanceSar.toLocaleString(),
                    ],
                    [
                      isArabic ? 'خصم التأمينات (الموظف)' : 'GOSI deduction (employee)',
                      selected.gosiEmployeeDeductionSar.toLocaleString(),
                    ],
                    [
                      isArabic ? 'مساهمة التأمينات (صاحب العمل)' : 'GOSI contribution (employer)',
                      selected.gosiEmployerContributionSar.toLocaleString(),
                    ],
                    [
                      isArabic ? 'صافي الراتب' : 'Net salary',
                      selected.netSalarySar.toLocaleString(),
                    ],
                  ],
                },
              ] as { title: string; rows: [string, string][] }[]
            ).map((section) => (
              <section key={section.title}>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">
                  {section.title}
                </h4>
                <dl className="divide-y divide-line rounded-xl border border-line">
                  {section.rows.map(([label, value]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-4 px-4 py-2.5"
                    >
                      <dt className="text-xs font-medium text-ink-secondary">{label}</dt>
                      <dd className="text-[13px] font-semibold text-ink-primary text-end tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </DrawerShell>
      )}

      {drawer === 'edit' && selected && (
        <EmployeeFormDrawer
          mode="edit"
          employee={selected}
          branches={branches}
          managers={managers}
          isArabic={isArabic}
          onClose={closeOverlay}
          onSaved={afterMutation}
        />
      )}

      {drawer === 'change' && selected && (
        <EmploymentChangeDrawer
          employee={selected}
          branches={branches}
          managers={managers}
          isArabic={isArabic}
          onClose={closeOverlay}
          onApplied={afterMutation}
        />
      )}

      {drawer === 'deactivate' && selected && (
        <DeactivateEmployeeDialog
          employee={selected}
          pendingApprovals={pendingApprovals}
          isArabic={isArabic}
          onClose={closeOverlay}
          onDone={afterMutation}
        />
      )}

      {temporaryPassword && (
        <TemporaryPasswordModal
          password={temporaryPassword.password}
          employeeName={temporaryPassword.name}
          isArabic={isArabic}
          onClose={() => setTemporaryPassword(null)}
        />
      )}

      {checklistTarget && (
        <ModalShell
          open={true}
          usePortal={false}
          onClose={closeChecklist}
          maxWidthClass="max-w-md"
          closeLabel={isArabic ? 'إغلاق' : 'Close'}
          title={`${checklistTarget.name} — ${isArabic ? 'قائمة المهام' : 'Checklist'}`}
          footer={
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={closeChecklist}>
                {isArabic ? 'إغلاق' : 'Close'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (addingChecklistTask || newTaskTitle.trim().length < 2) return;
                const seq = checklistRequestSeqRef.current;
                const targetId = checklistTarget.id;
                setAddingChecklistTask(true);
                setChecklistError(null);
                try {
                  const created = await addChecklistTask(targetId, {
                    title: newTaskTitle.trim(),
                    flow: newTaskFlow,
                    category: 'HR',
                  });
                  if (checklistRequestSeqRef.current !== seq) return;
                  setChecklistTasks((prev) => [...prev.filter((t) => t.id !== created.id), created]);
                  setNewTaskTitle('');
                } catch (err: any) {
                  if (checklistRequestSeqRef.current !== seq) return;
                  setChecklistError(err?.message || 'Failed to add checklist task.');
                } finally {
                  if (checklistRequestSeqRef.current === seq) {
                    setAddingChecklistTask(false);
                  }
                }
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={isArabic ? 'إضافة مهمة جديدة...' : 'New task title...'}
                aria-label={isArabic ? 'عنوان المهمة الجديدة' : 'New task title'}
                className={cn(inputClassName, 'flex-1 min-w-[140px]')}
              />
              <select
                value={newTaskFlow}
                onChange={(e) => setNewTaskFlow(e.target.value as 'ONBOARDING' | 'OFFBOARDING')}
                aria-label={isArabic ? 'نوع المسار' : 'Checklist flow'}
                className={selectClassName}
              >
                <option value="ONBOARDING">ONBOARDING</option>
                <option value="OFFBOARDING">OFFBOARDING</option>
              </select>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={addingChecklistTask || newTaskTitle.trim().length < 2}
              >
                + {isArabic ? 'إضافة' : 'Add Task'}
              </Button>
            </form>

            {checklistError && <StateNotice tone="error">{checklistError}</StateNotice>}

            {checklistLoading && (
              <p className="text-xs text-ink-muted">
                {isArabic ? 'جاري تحميل المهام...' : 'Loading checklist...'}
              </p>
            )}

            {!checklistLoading && checklistTasks.length === 0 && !checklistError && (
              <p className="text-xs text-ink-muted">
                {isArabic ? 'لا توجد مهام مسجلة.' : 'No checklist tasks found.'}
              </p>
            )}

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {checklistTasks.map((task) => (
                <label
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-subtle/40 p-2.5 text-xs hover:bg-surface-subtle/70 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={task.status === 'DONE'}
                      className="h-4 w-4 rounded border-line accent-brand-600 dark:accent-brand-400"
                      onChange={async () => {
                        const seq = checklistRequestSeqRef.current;
                        const targetId = checklistTarget.id;
                        const next = task.status === 'DONE' ? 'PENDING' : 'DONE';
                        try {
                          const updated = await toggleChecklistTask(targetId, task.id, next);
                          if (checklistRequestSeqRef.current !== seq) return;
                          setChecklistTasks((prev) =>
                            prev.map((t) => (t.id === updated.id ? updated : t)),
                          );
                        } catch (err: any) {
                          if (checklistRequestSeqRef.current !== seq) return;
                          setChecklistError(err?.message || 'Failed to update task.');
                        }
                      }}
                    />
                    <span
                      className={
                        task.status === 'DONE'
                          ? 'line-through text-ink-muted'
                          : 'text-ink-primary font-medium'
                      }
                    >
                      {task.title}
                    </span>
                  </div>
                  <Badge tone={task.flow === 'OFFBOARDING' ? 'warning' : 'info'}>
                    {task.flow}
                  </Badge>
                </label>
              ))}
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
};
