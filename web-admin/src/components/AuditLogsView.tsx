import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  Globe,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  ApiError,
  AuditLogItem,
  fetchAuditLogs,
  fetchHttpRequestLogs,
  HttpRequestLogItem,
  PaginatedAuditLogs,
} from '../api/client';
import { Badge, BadgeTone } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardContent, CardHeader } from './ui/Card';
import { inputClassName, selectClassName } from './ui/FormControls';
import { ModalShell } from './ui/ModalShell';
import { PageHeader } from './ui/PageHeader';
import { EmptyState, StateNotice } from './ui/StateNotice';
import { cn } from './ui/cn';

interface AuditLogsViewProps {
  isArabic: boolean;
}

const RESOURCE_OPTIONS = [
  { value: 'ALL', labelEn: 'All Resources', labelAr: 'كل الموارد' },
  { value: 'User', labelEn: 'Employees (User)', labelAr: 'الموظفون' },
  { value: 'AuthSession', labelEn: 'Auth & Sessions', labelAr: 'الجلسات والدخول' },
  { value: 'EmploymentChange', labelEn: 'Employment Changes', labelAr: 'التغييرات الوظيفية' },
  { value: 'AttendanceRecord', labelEn: 'Attendance', labelAr: 'الحضور والانصراف' },
  { value: 'LeaveRequest', labelEn: 'Leave Requests', labelAr: 'طلبات الإجازات' },
  { value: 'Branch', labelEn: 'Branches', labelAr: 'الفروع' },
  { value: 'Payroll', labelEn: 'Payroll & WPS', labelAr: 'الرواتب ومدد' },
];

const ACTION_OPTIONS = [
  { value: 'ALL', labelEn: 'All Actions', labelAr: 'كل العمليات' },
  { value: 'AUTH_', labelEn: 'Authentication (AUTH_*)', labelAr: 'عمليات المصادقة' },
  { value: 'EMPLOYEE_', labelEn: 'Employee Lifecycle (EMPLOYEE_*)', labelAr: 'إدارة الموظفين' },
  { value: 'EMPLOYMENT_', labelEn: 'Career & Salary (EMPLOYMENT_*)', labelAr: 'الترقيات والرواتب' },
  { value: 'ATTENDANCE_', labelEn: 'Attendance (ATTENDANCE_*)', labelAr: 'سجلات الحضور' },
  { value: 'LEAVE_', labelEn: 'Leaves (LEAVE_*)', labelAr: 'الإجازات' },
  { value: 'BRANCH_', labelEn: 'Branches (BRANCH_*)', labelAr: 'الفروع' },
  { value: 'PAYROLL_', labelEn: 'Payroll (PAYROLL_*)', labelAr: 'الرواتب' },
];

function actionTone(action: string): BadgeTone {
  if (
    action.includes('FAILED') ||
    action.includes('LOCKED') ||
    action.includes('REJECTED') ||
    action.includes('DEACTIVATED') ||
    action.includes('FORBIDDEN') ||
    action.includes('REUSE')
  ) {
    return 'danger';
  }
  if (
    action.includes('CREATED') ||
    action.includes('APPROVED') ||
    action.includes('ACCEPTED') ||
    action.includes('REACTIVATED') ||
    action.includes('SUCCESS')
  ) {
    return 'success';
  }
  return 'warning';
}

function methodTone(method: string): BadgeTone {
  if (method === 'DELETE') return 'danger';
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') return 'brand';
  return 'info';
}

type PageToken = number | 'ellipsis-start' | 'ellipsis-end';

function getVisiblePages(current: number, total: number): PageToken[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: PageToken[] = [1];
  const windowStart = Math.max(2, current - 1);
  const windowEnd = Math.min(total - 1, current + 1);

  if (windowStart > 3) {
    pages.push('ellipsis-start');
  } else if (windowStart === 3) {
    pages.push(2);
  }

  for (let p = windowStart; p <= windowEnd; p += 1) {
    pages.push(p);
  }

  if (windowEnd < total - 2) {
    pages.push('ellipsis-end');
  } else if (windowEnd === total - 2) {
    pages.push(total - 1);
  }

  pages.push(total);
  return pages;
}

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({ isArabic }) => {
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [resource, setResource] = useState('ALL');
  const [action, setAction] = useState('ALL');
  const [data, setData] = useState<PaginatedAuditLogs | null>(null);
  const [httpLogs, setHttpLogs] = useState<HttpRequestLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const loadSeqRef = useRef(0);

  const loadPage = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [response, httpItems] = await Promise.all([
        fetchAuditLogs({
          page,
          pageSize: 50,
          search,
          resource,
          action,
        }),
        fetchHttpRequestLogs(50).catch(() => []),
      ]);
      if (loadSeqRef.current !== seq) return;
      setData(response);
      setHttpLogs(httpItems);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setError(
        err instanceof ApiError
          ? err.message
          : isArabic
            ? 'تعذر تحميل سجلات النظام.'
            : 'Unable to load system audit logs.',
      );
    } finally {
      if (loadSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [page, search, resource, action, isArabic]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const visiblePages = getVisiblePages(page, totalPages);

  const handleCopyJson = async () => {
    if (!selectedLog) return;
    const text = JSON.stringify(selectedLog.detailsJson ?? {}, null, 2);
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setCopiedJson(false);
    }
  };

  const systemActorLabel = isArabic ? 'النظام / غير مصادق' : 'System / Unauthenticated';

  return (
    <div className="space-y-6">
      <PageHeader
        title={isArabic ? 'سجل التدقيق والعمليات الأمنية' : 'System & Security Audit Trail'}
        subtitle={
          isArabic
            ? 'يتم إرسال 50 سجلاً لكل صفحة (بحد أقصى 20 صفحة نشطة) عند الطلب لكل صفحة'
            : 'Paginated on-demand delivery: 50 logs per page across up to 20 pages (1,000 recent events)'
        }
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" className="tabular-nums">
              {isArabic ? 'الإجمالي:' : 'Total:'} {data?.total ?? 0}
            </Badge>
            <Badge tone="brand" className="tabular-nums">
              {isArabic ? 'الصفحة:' : 'Page:'} {data?.page ?? page} / {totalPages}
            </Badge>
          </div>
        }
        actions={
          <Button
            variant="navy"
            size="sm"
            loading={loading}
            onClick={() => void loadPage()}
          >
            {!loading && <RefreshCw size={14} aria-hidden="true" />}
            <span>{isArabic ? 'تحديث الصفحة' : 'Refresh Page'}</span>
          </Button>
        }
      />

      {/* Filters Toolbar */}
      <Card padding="sm">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2 flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute top-1/2 -translate-y-1/2 start-3 text-ink-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label={isArabic ? 'بحث في سجلات التدقيق' : 'Search audit logs'}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  isArabic
                    ? 'ابحث بالعملية، الموظف، البريد، أو عنوان IP...'
                    : 'Search by action, actor name/email/ID, resource, or IP...'
                }
                className={cn(inputClassName, 'ps-9 pe-3')}
              />
            </div>
            <Button type="submit" variant="primary" size="sm" className="min-h-[38px] shrink-0">
              {isArabic ? 'بحث' : 'Search'}
            </Button>
          </div>

          <select
            aria-label={isArabic ? 'تصفية حسب المورد' : 'Filter by resource'}
            value={resource}
            onChange={(e) => {
              setPage(1);
              setResource(e.target.value);
            }}
            className={cn(selectClassName, 'w-full')}
          >
            {RESOURCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {isArabic ? opt.labelAr : opt.labelEn}
              </option>
            ))}
          </select>

          <select
            aria-label={isArabic ? 'تصفية حسب العملية' : 'Filter by action'}
            value={action}
            onChange={(e) => {
              setPage(1);
              setAction(e.target.value);
            }}
            className={cn(selectClassName, 'w-full')}
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {isArabic ? opt.labelAr : opt.labelEn}
              </option>
            ))}
          </select>
        </form>
      </Card>

      {error && <StateNotice tone="error">{error}</StateNotice>}

      {/* Logs Container: Mobile Cards (< md) + Structured Desktop Table (>= md) */}
      <Card className="overflow-hidden">
        {/* Mobile Log Cards (< md) */}
        <div className="md:hidden divide-y divide-line">
          {loading ? (
            <div className="py-12 px-4 text-center text-xs text-ink-muted font-semibold">
              {isArabic
                ? `جاري تحميل الصفحة ${page} (50 سجلاً)...`
                : `Loading page ${page} (up to 50 audit logs)...`}
            </div>
          ) : !data || data.items.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<ShieldAlert size={20} />}
                title={
                  isArabic
                    ? 'لا توجد سجلات مطابقة لمعايير البحث.'
                    : 'No audit log entries match the current filters.'
                }
              />
            </div>
          ) : (
            data.items.map((item) => (
              <div key={item.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Badge tone={actionTone(item.action)}>{item.action}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-ink-secondary">
                    <Clock size={12} className="text-ink-muted" aria-hidden="true" />
                    {new Date(item.createdAt).toLocaleString(isArabic ? 'ar-SA' : 'en-SA', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    {item.actor ? (
                      <div className="space-y-0.5">
                        <div className="font-semibold text-ink-primary inline-flex items-center gap-1 max-w-full">
                          <UserCheck
                            size={13}
                            className="text-brand-teal flex-shrink-0"
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.actor.name}</span>
                          <span className="text-xs font-mono text-ink-muted tabular-nums">
                            ({item.actor.employeeId})
                          </span>
                        </div>
                        <p className="text-xs text-ink-secondary truncate">
                          {item.actor.email} · {item.actor.role}
                        </p>
                      </div>
                    ) : (
                      <span className="text-ink-muted italic text-xs">{systemActorLabel}</span>
                    )}
                  </div>

                  <Badge tone="neutral">{item.resource}</Badge>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs text-ink-secondary">
                    <Globe size={12} className="text-ink-muted" aria-hidden="true" />
                    {item.ipAddress || '—'}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCopiedJson(false);
                      setSelectedLog(item);
                    }}
                  >
                    <FileCode2
                      size={13}
                      className="text-brand-600 dark:text-brand-400"
                      aria-hidden="true"
                    />
                    <span>{isArabic ? 'عرض البيانات' : 'Inspect JSON'}</span>
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Structured Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[920px] text-start border-collapse">
            <thead>
              <tr className="border-b border-line bg-surface-subtle text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-3 px-4 text-start">{isArabic ? 'التوقيت' : 'Timestamp'}</th>
                <th className="py-3 px-4 text-start">{isArabic ? 'العملية' : 'Action'}</th>
                <th className="py-3 px-4 text-start">{isArabic ? 'المورد' : 'Resource'}</th>
                <th className="py-3 px-4 text-start">{isArabic ? 'المنفذ' : 'Actor'}</th>
                <th className="py-3 px-4 text-start">{isArabic ? 'عنوان IP' : 'IP Address'}</th>
                <th className="py-3 px-4 text-end">{isArabic ? 'التفاصيل' : 'Details'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-ink-muted font-semibold">
                    {isArabic
                      ? `جاري تحميل الصفحة ${page} (50 سجلاً)...`
                      : `Loading page ${page} (up to 50 audit logs)...`}
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6">
                    <EmptyState
                      icon={<ShieldAlert size={20} />}
                      title={
                        isArabic
                          ? 'لا توجد سجلات مطابقة لمعايير البحث.'
                          : 'No audit log entries match the current filters.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface-subtle/60 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap text-ink-secondary font-mono tabular-nums text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock size={12} className="text-ink-muted" aria-hidden="true" />
                        {new Date(item.createdAt).toLocaleString(isArabic ? 'ar-SA' : 'en-SA', {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Badge tone={actionTone(item.action)}>{item.action}</Badge>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-semibold text-ink-primary">
                      {item.resource}
                    </td>
                    <td className="py-3 px-4">
                      {item.actor ? (
                        <div className="flex flex-col">
                          <span className="font-semibold text-ink-primary inline-flex items-center gap-1">
                            <UserCheck
                              size={12}
                              className="text-brand-teal flex-shrink-0"
                              aria-hidden="true"
                            />
                            <span>{item.actor.name}</span>
                            <span className="text-xs font-mono text-ink-muted tabular-nums">
                              ({item.actor.employeeId})
                            </span>
                          </span>
                          <span className="text-xs text-ink-secondary">
                            {item.actor.email} · {item.actor.role}
                          </span>
                        </div>
                      ) : (
                        <span className="text-ink-muted italic text-xs">{systemActorLabel}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono tabular-nums text-xs text-ink-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Globe size={12} className="text-ink-muted" aria-hidden="true" />
                        {item.ipAddress || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCopiedJson(false);
                          setSelectedLog(item);
                        }}
                      >
                        <FileCode2
                          size={13}
                          className="text-brand-600 dark:text-brand-400"
                          aria-hidden="true"
                        />
                        <span>{isArabic ? 'عرض البيانات' : 'Inspect JSON'}</span>
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Windowed Ellipsis Paginator Footer */}
        <div className="px-4 py-3 border-t border-line bg-surface-subtle/60 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-ink-secondary font-medium text-center sm:text-start tabular-nums">
            {isArabic
              ? `عرض ${data?.items.length ?? 0} سجل في الصفحة ${page} من أصل ${totalPages} صفحات متاحة (50 سجل لكل طلب)`
              : `Showing ${data?.items.length ?? 0} logs on page ${page} of ${totalPages} (50 logs fetched per page request, max 20 pages)`}
          </div>

          <nav
            aria-label={isArabic ? 'ترقيم صفحات سجل التدقيق' : 'Audit logs pagination'}
            className="flex flex-wrap items-center justify-center gap-1"
          >
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label={isArabic ? 'الصفحة السابقة' : 'Previous page'}
              title={isArabic ? 'الصفحة السابقة' : 'Previous Page'}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-line bg-surface-card text-ink-secondary disabled:opacity-40 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft size={15} className="rtl:rotate-180" aria-hidden="true" />
            </button>

            {visiblePages.map((token) =>
              typeof token === 'number' ? (
                <button
                  key={token}
                  type="button"
                  disabled={loading}
                  aria-current={token === page ? 'page' : undefined}
                  onClick={() => setPage(token)}
                  className={cn(
                    'min-h-[36px] min-w-[36px] px-2.5 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 disabled:cursor-not-allowed',
                    token === page
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-surface-card border border-line text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary',
                  )}
                >
                  {token}
                </button>
              ) : (
                <span
                  key={token}
                  aria-hidden="true"
                  className="min-h-[36px] px-1.5 inline-flex items-center justify-center text-xs text-ink-muted"
                >
                  …
                </span>
              ),
            )}

            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label={isArabic ? 'الصفحة التالية' : 'Next page'}
              title={isArabic ? 'الصفحة التالية' : 'Next Page'}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-line bg-surface-card text-ink-secondary disabled:opacity-40 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight size={15} className="rtl:rotate-180" aria-hidden="true" />
            </button>
          </nav>
        </div>
      </Card>

      {/* Live HTTP API Request Logs Section */}
      {httpLogs.length > 0 && (
        <Card>
          <CardHeader
            title={
              isArabic
                ? 'سجل طلبات واجهة البرمجة الحية (HTTP API Logs)'
                : 'Live HTTP API Request Stream (/api/audit-logs/http)'
            }
            action={
              <Badge tone="neutral" className="font-mono tabular-nums">
                {Math.min(httpLogs.length, 20)} / {httpLogs.length}{' '}
                {isArabic ? 'طلب حديث' : 'recent requests'}
              </Badge>
            }
          />
          <CardContent>
            {/* Mobile HTTP Cards (< md) */}
            <div className="md:hidden space-y-2.5">
              {httpLogs.slice(0, 20).map((item) => (
                <div
                  key={`mobile-http-${item.requestId}-${item.timestamp}`}
                  className="rounded-xl border border-line bg-surface-subtle/60 p-3 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge tone={methodTone(item.method)}>{item.method}</Badge>
                      <Badge tone={item.statusCode >= 400 ? 'danger' : 'success'}>
                        {item.statusCode}
                      </Badge>
                    </div>
                    <span className="font-mono tabular-nums text-ink-muted">
                      {item.durationMs}ms · {new Date(item.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="font-mono text-ink-primary break-all">{item.path}</p>
                  <p className="font-mono text-ink-muted tabular-nums">
                    {isArabic ? 'المعرف:' : 'Req ID:'} {item.requestId.slice(0, 8)}
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop HTTP Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[820px] text-start text-xs font-mono tabular-nums border-collapse">
                <thead>
                  <tr className="border-b border-line text-[11px] text-ink-muted uppercase tracking-wider bg-surface-subtle">
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الوقت' : 'Time'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الطريقة' : 'Method'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'المسار' : 'Path'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الزمن' : 'Latency'}</th>
                    <th className="py-2.5 px-3 text-end">{isArabic ? 'معرف الطلب' : 'Request ID'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {httpLogs.slice(0, 20).map((item) => (
                    <tr
                      key={`${item.requestId}-${item.timestamp}`}
                      className="hover:bg-surface-subtle/60 transition-colors"
                    >
                      <td className="py-2 px-3 text-ink-secondary whitespace-nowrap">
                        {new Date(item.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3">
                        <Badge tone={methodTone(item.method)}>{item.method}</Badge>
                      </td>
                      <td className="py-2 px-3 text-ink-primary">{item.path}</td>
                      <td className="py-2 px-3">
                        <Badge tone={item.statusCode >= 400 ? 'danger' : 'success'}>
                          {item.statusCode}
                        </Badge>
                      </td>
                      <td className="py-2 px-3 text-ink-secondary">{item.durationMs}ms</td>
                      <td className="py-2 px-3 text-ink-muted text-end">
                        {item.requestId.slice(0, 8)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* JSON Payload Modal */}
      <ModalShell
        open={Boolean(selectedLog)}
        onClose={() => {
          setSelectedLog(null);
          setCopiedJson(false);
        }}
        title={
          selectedLog ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={actionTone(selectedLog.action)}>{selectedLog.action}</Badge>
              <span>{isArabic ? 'تفاصيل سجل التدقيق' : 'Audit Event Payload'}</span>
            </div>
          ) : (
            ''
          )
        }
        subtitle={selectedLog ? `ID: ${selectedLog.id}` : undefined}
        maxWidthClass="max-w-lg"
        closeLabel={isArabic ? 'إغلاق' : 'Close'}
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={() => void handleCopyJson()}>
              {copiedJson ? (
                <>
                  <Check size={14} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>{isArabic ? 'تم النسخ' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy size={14} aria-hidden="true" />
                  <span>{isArabic ? 'نسخ JSON' : 'Copy JSON'}</span>
                </>
              )}
            </Button>
            <Button
              variant="navy"
              size="sm"
              onClick={() => {
                setSelectedLog(null);
                setCopiedJson(false);
              }}
            >
              {isArabic ? 'إغلاق' : 'Close'}
            </Button>
          </div>
        }
      >
        {selectedLog && (
          <div className="space-y-4">
            <div className="space-y-2 text-xs rounded-xl bg-surface-subtle border border-line p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">{isArabic ? 'المورد:' : 'Resource:'}</span>
                <span className="font-semibold text-ink-primary">{selectedLog.resource}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">{isArabic ? 'المنفذ:' : 'Actor:'}</span>
                <span className="font-semibold text-ink-primary">
                  {selectedLog.actor
                    ? `${selectedLog.actor.name} (${selectedLog.actor.employeeId})`
                    : systemActorLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">{isArabic ? 'عنوان IP:' : 'IP Address:'}</span>
                <span className="font-mono tabular-nums text-ink-primary">
                  {selectedLog.ipAddress || '—'}
                </span>
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                {isArabic ? 'تفاصيل الحدث (JSON)' : 'Event Metadata (JSON)'}
              </p>
              <pre className="rounded-xl bg-brand-navyDark text-emerald-300 border border-line p-3.5 text-xs font-mono overflow-x-auto max-h-72">
                {JSON.stringify(selectedLog.detailsJson ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
};
