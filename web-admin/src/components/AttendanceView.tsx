import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Search,
  Radio,
  MapPin,
  Fingerprint,
  Cpu,
  Clock,
  X,
  AlertTriangle,
  Laptop,
  RefreshCw,
} from 'lucide-react';
import { AdminBranch, LivePunchLog } from '../data/mockAdminData';
import {
  fetchAdminBranches,
  fetchAttendanceExceptions,
  reviewAttendanceException,
  fetchPendingRemoteRequests,
  decideRemoteRequest,
  AttendanceExceptionItem,
  RemoteWorkRequestItem,
} from '../api/client';
import { assignShift, createShift, listShifts, ShiftItem } from '../api/copilotApi';
import { fetchEmployees, type EmployeeApiRecord } from '../api/employeesApi';
import { PageHeader } from './ui/PageHeader';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import { ModalShell } from './ui/ModalShell';
import { StateNotice, EmptyState } from './ui/StateNotice';
import { FormField, inputClassName, selectClassName } from './ui/FormControls';
import { cn } from './ui/cn';

interface AttendanceViewProps {
  selectedPunch: LivePunchLog | null;
  onCloseInspection: () => void;
  onSelectPunch: (punch: LivePunchLog) => void;
  isArabic: boolean;
  attendance: LivePunchLog[];
}

type StatusFilter = 'ALL' | 'VERIFIED' | 'FLAGGED' | 'REJECTED';

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  selectedPunch,
  onCloseInspection,
  onSelectPunch,
  isArabic,
  attendance,
}) => {
  const [activeTab, setActiveTab] = useState<'PUNCHES' | 'EXCEPTIONS' | 'REMOTE_REQUESTS' | 'SHIFTS'>('PUNCHES');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [branches, setBranches] = useState<AdminBranch[]>([]);
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [shiftName, setShiftName] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('17:00');
  const [shiftEmployees, setShiftEmployees] = useState<EmployeeApiRecord[]>([]);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignShiftId, setAssignShiftId] = useState('');

  // Exceptions & Remote Requests State
  const [exceptions, setExceptions] = useState<AttendanceExceptionItem[]>([]);
  const [remoteRequests, setRemoteRequests] = useState<RemoteWorkRequestItem[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const extrasSeqRef = useRef(0);
  const shiftsSeqRef = useRef(0);
  const employeesSeqRef = useRef(0);
  const branchesSeqRef = useRef(0);

  const loadExtras = async () => {
    const extrasSeq = ++extrasSeqRef.current;
    const shiftsSeq = ++shiftsSeqRef.current;
    const employeesSeq = ++employeesSeqRef.current;
    const branchesSeq = ++branchesSeqRef.current;
    try {
      setLoadingExtras(true);
      const [exList, reqList, shiftList, empPage, branchList] = await Promise.all([
        Promise.resolve(fetchAttendanceExceptions())
          .then((rows) => (Array.isArray(rows) ? rows : []))
          .catch(() => [] as AttendanceExceptionItem[]),
        Promise.resolve(fetchPendingRemoteRequests())
          .then((rows) => (Array.isArray(rows) ? rows : []))
          .catch(() => [] as RemoteWorkRequestItem[]),
        Promise.resolve(listShifts())
          .then((rows) => (Array.isArray(rows) ? rows : []))
          .catch(() => [] as ShiftItem[]),
        Promise.resolve(fetchEmployees({ status: 'ACTIVE', pageSize: 100 }))
          .then((page) => page ?? { items: [] as EmployeeApiRecord[], total: 0, page: 1, pageSize: 100 })
          .catch(() => ({
            items: [] as EmployeeApiRecord[],
            total: 0,
            page: 1,
            pageSize: 100,
          })),
        Promise.resolve(fetchAdminBranches())
          .then((rows) => (Array.isArray(rows) ? rows : []))
          .catch(() => [] as AdminBranch[]),
      ]);
      if (extrasSeqRef.current === extrasSeq) {
        setExceptions(exList);
        setRemoteRequests(reqList);
      }
      if (shiftsSeqRef.current === shiftsSeq) {
        setShifts(shiftList);
        if (shiftList.length > 0) {
          setAssignShiftId((prev) => (prev ? prev : shiftList[0].id));
        }
      }
      if (employeesSeqRef.current === employeesSeq) {
        const empItems = empPage.items || [];
        setShiftEmployees(empItems);
        if (empItems.length > 0) {
          setAssignUserId((prev) => (prev ? prev : empItems[0].id));
        }
      }
      if (branchesSeqRef.current === branchesSeq) {
        setBranches(branchList);
      }
    } catch {
      // Non-blocking fallback
    } finally {
      if (extrasSeqRef.current === extrasSeq) {
        setLoadingExtras(false);
      }
    }
  };

  useEffect(() => {
    void loadExtras();
  }, []);

  const handleReviewException = async (id: string, decision: 'ACCEPTED' | 'ESCALATED') => {
    try {
      await reviewAttendanceException(id, decision, 'Reviewed via Web Admin Console');
      setFeedbackMsg({
        text: isArabic
          ? `تم تحديث الاستثناء بنجاح (${decision === 'ACCEPTED' ? 'مقبول' : 'تم التصعيد'})`
          : `Exception marked as ${decision.toLowerCase()} successfully.`,
        type: 'success',
      });
      void loadExtras();
    } catch (err: any) {
      setFeedbackMsg({
        text: err?.message || 'Failed to review exception',
        type: 'error',
      });
    }
  };

  const handleDecideRemote = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await decideRemoteRequest(id, decision);
      setFeedbackMsg({
        text: isArabic
          ? `تم تحديث طلب العمل عن بعد (${decision === 'APPROVED' ? 'مقبول' : 'مرفوض'})`
          : `Remote request ${decision.toLowerCase()} successfully.`,
        type: 'success',
      });
      void loadExtras();
    } catch (err: any) {
      setFeedbackMsg({
        text: err?.message || 'Failed to decide remote request',
        type: 'error',
      });
    }
  };

  const filteredLogs = attendance.filter((log) => {
    if (statusFilter !== 'ALL' && log.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        log.employeeName.toLowerCase().includes(q) ||
        log.employeeId.toLowerCase().includes(q) ||
        log.branchName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openExceptionsCount = exceptions.filter((e) => e.status === 'OPEN').length;
  const pendingRemoteCount = remoteRequests.filter((r) => r.status === 'PENDING').length;

  const renderPunchStatusBadge = (log: LivePunchLog) => {
    if (log.status === 'VERIFIED') {
      return (
        <Badge tone="success" className="gap-1">
          <ShieldCheck size={12} aria-hidden="true" />
          <span>{log.status}</span>
        </Badge>
      );
    }
    if (log.status === 'REJECTED') {
      return (
        <Badge tone="danger" className="gap-1">
          <XCircle size={12} aria-hidden="true" />
          <span>{log.status}</span>
        </Badge>
      );
    }
    return (
      <Badge tone="warning" className="gap-1">
        <ShieldAlert size={12} aria-hidden="true" />
        <span>{log.status}</span>
      </Badge>
    );
  };

  const ATTESTATION_PRESENTATION: Record<
    NonNullable<LivePunchLog['attestationStatus']>,
    { tone: 'success' | 'neutral' | 'danger' | 'warning'; label: string; labelAr: string }
  > = {
    VERIFIED: { tone: 'success', label: 'DEVICE SIGNED', labelAr: 'موقعة بجهاز' },
    UNATTESTED: { tone: 'neutral', label: 'UNATTESTED', labelAr: 'غير موثقة' },
    FAILED: { tone: 'danger', label: 'BAD SIGNATURE', labelAr: 'توقيع غير صالح' },
    REPLAYED: { tone: 'warning', label: 'REPLAYED', labelAr: 'بصمة مكررة' },
  };

  const renderAttestationBadge = (log: LivePunchLog) => {
    const status = log.attestationStatus;
    if (!status) return null;
    const presentation = ATTESTATION_PRESENTATION[status];
    return (
      <Badge
        tone={presentation.tone}
        className="gap-1"
        title={log.attestationReason ?? presentation.label}
      >
        <Fingerprint size={12} aria-hidden="true" />
        <span>{isArabic ? presentation.labelAr : presentation.label}</span>
      </Badge>
    );
  };

  // Dynamic audit derivations for selectedPunch
  const matchedBranch = selectedPunch
    ? branches.find(
        (b) => b.name === selectedPunch.branchName || b.nameAr === selectedPunch.branchName,
      )
    : undefined;
  const outsideFlagMatch = selectedPunch?.securityFlags
    .map((f) => f.match(/OUTSIDE_GEOFENCE_(\d+)M/i))
    .find(Boolean);
  const parsedFlagRadius = outsideFlagMatch ? Number(outsideFlagMatch[1]) : NaN;
  const branchRadiusMeters =
    matchedBranch?.geofenceRadiusMeters ??
    (Number.isFinite(parsedFlagRadius) && parsedFlagRadius > 0 ? parsedFlagRadius : 150);
  const hasOutsideGeofenceFlag = Boolean(
    selectedPunch?.securityFlags.some((f) => /OUTSIDE_GEOFENCE/i.test(f)),
  );
  const isGeofencePassed = selectedPunch
    ? selectedPunch.securityFlags.includes('AUTHORIZED_REMOTE_HUB') ||
      (!hasOutsideGeofenceFlag && selectedPunch.distanceMeters <= branchRadiusMeters)
    : false;

  const getNtpLayerState = (punch: LivePunchLog) => {
    const hasDrift = punch.securityFlags.some((f) => /NTP|CLOCK|DRIFT|TIME/i.test(f));
    if (hasDrift) {
      return {
        tone: 'danger' as const,
        label: isArabic ? 'انحراف التوقيت' : 'DRIFT',
        detail: isArabic
          ? 'تم رصد اختلاف في توقيت الجهاز مقارنة بالخادم'
          : 'Device clock drift exceeded server NTP tolerance',
      };
    }
    if (punch.wasOfflineSynced) {
      return {
        tone: 'warning' as const,
        label: isArabic ? 'مزامنة لاحقة' : 'OFFLINE SYNCED',
        detail: isArabic
          ? 'تم تسجيل البصمة دون اتصال ومزامنتها لاحقاً'
          : 'Recorded offline and synced against server NTP later',
      };
    }
    if (punch.status === 'REJECTED') {
      return {
        tone: 'danger' as const,
        label: isArabic ? 'غير موثق' : 'UNVERIFIED',
        detail: isArabic
          ? 'تعذر اعتماد التوقيت لأن البصمة مرفوضة أمنياً'
          : 'Timestamp not trusted due to rejected security check',
      };
    }
    if (punch.status === 'FLAGGED') {
      return {
        tone: 'warning' as const,
        label: isArabic ? 'مُبلغ' : 'FLAGGED',
        detail: isArabic
          ? 'التوقيت ضمن النطاق مع وجود تنبيهات في طبقات أخرى'
          : 'Clock check logged; other security layers raised flags',
      };
    }
    return {
      tone: 'success' as const,
      label: isArabic ? 'متزامن' : 'PASS',
      detail: isArabic
        ? 'مقارنة توقيت الجهاز مع توقيت الخادم (≤ 5 دقائق)'
        : 'Client-server drift check (≤ 5 min)',
    };
  };

  const tabButtonClass = (active: boolean) =>
    cn(
      'min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
      active
        ? 'bg-brand-navy text-white shadow-sm dark:bg-brand-600'
        : 'bg-surface-card border border-line text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary',
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title={isArabic ? 'رادار الحضور وسجلات البصمة' : 'Live Attendance Radar'}
        subtitle={
          isArabic
            ? 'مراقبة التحقق الجغرافي ذي الـ 6 طبقات والاستثناءات وطلبات العمل عن بُعد والورديات'
            : '6-layer anti-spoofing telemetry, exceptions review, remote requests, and shifts'
        }
        badge={<Badge tone="success">LIVE</Badge>}
        actions={
          <Button variant="outline" size="sm" onClick={() => void loadExtras()}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>{isArabic ? 'تحديث' : 'Refresh'}</span>
          </Button>
        }
      />

      {/* Feedback Alert */}
      {feedbackMsg && (
        <StateNotice
          tone={feedbackMsg.type}
          action={
            <button
              type="button"
              onClick={() => setFeedbackMsg(null)}
              aria-label={isArabic ? 'إغلاق الإشعار' : 'Dismiss notification'}
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
            >
              <X size={14} aria-hidden="true" />
            </button>
          }
        >
          {feedbackMsg.text}
        </StateNotice>
      )}

      {/* Top Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('PUNCHES')}
          className={tabButtonClass(activeTab === 'PUNCHES')}
        >
          <Radio size={14} aria-hidden="true" />
          <span>{isArabic ? 'رادار الحضور وسجلات البصمة' : 'Live Radar & Punches'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('EXCEPTIONS')}
          className={tabButtonClass(activeTab === 'EXCEPTIONS')}
        >
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{isArabic ? 'مراجعة الاستثناءات' : 'Exceptions Review'}</span>
          {openExceptionsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-amber-700 text-white">
              {openExceptionsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('REMOTE_REQUESTS')}
          className={tabButtonClass(activeTab === 'REMOTE_REQUESTS')}
        >
          <Laptop size={14} aria-hidden="true" />
          <span>{isArabic ? 'طلبات العمل عن بعد' : 'Remote Requests'}</span>
          {pendingRemoteCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-sky-700 text-white">
              {pendingRemoteCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('SHIFTS');
            const shiftsSeq = ++shiftsSeqRef.current;
            void Promise.resolve(listShifts())
              .then((rows) => (Array.isArray(rows) ? rows : []))
              .then((safeRows) => {
                if (shiftsSeqRef.current !== shiftsSeq) return;
                setShifts(safeRows);
                if (safeRows.length > 0) {
                  setAssignShiftId((prev) => (prev ? prev : safeRows[0].id));
                }
              })
              .catch((err: any) => {
                if (shiftsSeqRef.current !== shiftsSeq) return;
                setFeedbackMsg({ text: err?.message || 'Failed to load shifts.', type: 'error' });
              });
            if (shiftEmployees.length === 0) {
              const employeesSeq = ++employeesSeqRef.current;
              void Promise.resolve(fetchEmployees({ status: 'ACTIVE', pageSize: 100 }))
                .then((empPage) => {
                  if (employeesSeqRef.current !== employeesSeq) return;
                  const items = empPage?.items || [];
                  setShiftEmployees(items);
                  if (items.length > 0) {
                    setAssignUserId((prev) => (prev ? prev : items[0].id));
                  }
                })
                .catch(() => {});
            }
          }}
          className={tabButtonClass(activeTab === 'SHIFTS')}
        >
          <Clock size={14} aria-hidden="true" />
          <span>{isArabic ? 'الورديات' : 'Shifts'}</span>
        </button>
      </div>

      {/* Tab 1: Live Punches Radar */}
      {activeTab === 'PUNCHES' && (
        <div className="space-y-6">
          {/* Filter and Search Bar */}
          <Card padding="sm" className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <input
                type="text"
                placeholder={
                  isArabic ? 'البحث بالاسم أو الرقم الوظيفي...' : 'Search employee, ID, or branch...'
                }
                aria-label={isArabic ? 'البحث في سجلات البصمة' : 'Search attendance punches'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={cn(inputClassName, 'ps-9')}
              />
            </div>

            {/* Status Filter Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', 'VERIFIED', 'FLAGGED', 'REJECTED'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className={cn(
                    'min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
                    statusFilter === filter
                      ? 'bg-brand-navy text-white shadow-sm dark:bg-brand-600'
                      : 'bg-surface-subtle hover:bg-line/60 text-ink-secondary hover:text-ink-primary',
                  )}
                >
                  {filter === 'ALL'
                    ? isArabic
                      ? 'الكل'
                      : 'All Punches'
                    : filter === 'VERIFIED'
                      ? isArabic
                        ? 'مُعتمد (6 طبقات)'
                        : 'Verified (6-Layers)'
                      : filter === 'FLAGGED'
                        ? isArabic
                          ? 'مُشبوه أو مخالف'
                          : 'Flagged Anomalies'
                        : isArabic
                          ? 'مرفوض'
                          : 'Rejected'}
                </button>
              ))}
            </div>
          </Card>

          {/* Attendance Logs Container */}
          <Card className="p-4 sm:p-6">
            {filteredLogs.length === 0 ? (
              <EmptyState
                icon={<Radio size={20} aria-hidden="true" />}
                title={isArabic ? 'لا توجد سجلات بصمة مطابقة' : 'No matching attendance punches'}
                description={
                  isArabic
                    ? 'جرّب تغيير مرشح الحالة أو مسح نص البحث لعرض جميع السجلات.'
                    : 'Adjust your status filter or search query to view attendance telemetry.'
                }
                action={
                  (statusFilter !== 'ALL' || searchQuery) ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setSearchQuery('');
                      }}
                    >
                      {isArabic ? 'إعادة ضبط البحث' : 'Reset filters'}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                {/* Mobile Responsive Cards (< md) */}
                <div className="md:hidden space-y-3">
                  {filteredLogs.map((log) => (
                    <div
                      key={log.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectPunch(log)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectPunch(log);
                        }
                      }}
                      className="p-4 rounded-xl border border-line bg-surface-subtle/50 space-y-2.5 cursor-pointer hover:border-brand-600/40 dark:hover:border-brand-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-sm font-semibold text-ink-primary block truncate">
                            {log.employeeName}
                          </span>
                          <span className="text-xs text-ink-muted block font-mono tabular-nums truncate">
                            {log.employeeId} · {log.jobTitle}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {renderPunchStatusBadge(log)}
                          {renderAttestationBadge(log)}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs text-ink-secondary pt-2 border-t border-line">
                        <div>
                          <span className="text-[11px] text-ink-muted block">{isArabic ? 'النوع:' : 'Type:'}</span>
                          <span className="font-semibold text-ink-primary">{log.type}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-ink-muted block">{isArabic ? 'الوقت:' : 'Time:'}</span>
                          <span className="font-mono text-ink-primary tabular-nums">{log.timestamp}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-ink-muted block">{isArabic ? 'الفرع:' : 'Branch:'}</span>
                          <span className="truncate block">{log.branchName}</span>
                        </div>
                        <div>
                          <span className="text-[11px] text-ink-muted block">{isArabic ? 'المسافة:' : 'Distance:'}</span>
                          <span className="font-mono font-semibold text-ink-primary tabular-nums">
                            {log.distanceMeters}m
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Structured HTML Table (hidden on mobile) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-start text-xs sm:text-[13px] border-collapse">
                    <thead>
                      <tr className="border-b border-line bg-surface-subtle text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="py-3 px-3">{isArabic ? 'الموظف' : 'Employee'}</th>
                        <th className="py-3 px-3">{isArabic ? 'النوع' : 'Type'}</th>
                        <th className="py-3 px-3">{isArabic ? 'الوقت والتاريخ' : 'Time'}</th>
                        <th className="py-3 px-3">{isArabic ? 'الفرع' : 'Branch'}</th>
                        <th className="py-3 px-3">{isArabic ? 'المسافة' : 'Distance'}</th>
                        <th className="py-3 px-3">{isArabic ? 'دقة GPS' : 'Accuracy'}</th>
                        <th className="py-3 px-3">{isArabic ? 'الحالة' : 'Status'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line text-ink-primary">
                      {filteredLogs.map((log) => (
                        <tr
                          key={log.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectPunch(log)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectPunch(log);
                            }
                          }}
                          className="hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-3 pe-4">
                            <span className="font-semibold text-ink-primary block">
                              {log.employeeName}
                            </span>
                            <span className="text-xs text-ink-muted block font-mono tabular-nums">
                              {log.employeeId} · {log.jobTitle}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <Badge tone={log.type === 'CHECK_IN' ? 'info' : 'brand'}>
                              {log.type}
                            </Badge>
                          </td>
                          <td className="py-3 px-3 font-mono text-ink-secondary tabular-nums whitespace-nowrap">
                            {log.timestamp}
                          </td>
                          <td className="py-3 px-3 text-ink-secondary">{log.branchName}</td>
                          <td className="py-3 px-3 font-mono font-semibold text-ink-primary tabular-nums">
                            {log.distanceMeters}m
                          </td>
                          <td className="py-3 px-3 font-mono text-ink-secondary tabular-nums">
                            ±{log.accuracyMeters.toFixed(1)}m
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-col items-start gap-1">
                              {renderPunchStatusBadge(log)}
                              {renderAttestationBadge(log)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* Tab 2: Attendance Exceptions Review */}
      {activeTab === 'EXCEPTIONS' && (
        <Card className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
                {isArabic ? 'سجل استثناءات الحضور والانصراف' : 'Attendance Exceptions Queue'}
              </h2>
              <p className="text-xs text-ink-secondary">
                {isArabic
                  ? 'بصمات الخروج خارج النطاق الجغرافي أو الحالات المشبوهة التي تتطلب مراجعة الموارد البشرية'
                  : 'Check-outs outside geofence or telemetry anomalies requiring HR audit'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadExtras()}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{isArabic ? 'تحديث' : 'Refresh'}</span>
            </Button>
          </div>

          {loadingExtras ? (
            <div className="py-8 text-center text-xs text-ink-muted">Loading exceptions...</div>
          ) : exceptions.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle size={20} aria-hidden="true" />}
              title={isArabic ? 'لا توجد استثناءات معلقة للمراجعة' : 'No attendance exceptions recorded'}
              description={
                isArabic
                  ? 'جميع البصمات المسجلة مطابقة للسياسات الأمنية والنطاقات الجغرافية.'
                  : 'All recent check-ins and check-outs passed telemetry and geofence thresholds.'
              }
            />
          ) : (
            <div className="space-y-3">
              {exceptions.map((ex) => (
                <div
                  key={ex.id}
                  className="p-4 rounded-xl border border-line bg-surface-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-xs sm:text-[13px] text-ink-primary tabular-nums">
                        {ex.day.user.fullName} ({ex.day.user.employeeId})
                      </span>
                      <Badge
                        tone={
                          ex.status === 'OPEN'
                            ? 'warning'
                            : ex.status === 'ACCEPTED'
                              ? 'success'
                              : 'danger'
                        }
                      >
                        {ex.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      <strong className="text-ink-primary">{ex.type}</strong> —{' '}
                      {ex.detailsJson?.distanceMeters
                        ? `${ex.detailsJson.distanceMeters}m away from ${ex.detailsJson.branchName || 'branch'}`
                        : 'Non-standard punch telemetry'}
                    </p>
                    <span className="text-xs text-ink-muted block font-mono tabular-nums">
                      {ex.day.dateIso} · {new Date(ex.createdAt).toLocaleTimeString()}
                    </span>
                  </div>

                  {ex.status === 'OPEN' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        className="bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-emerald-600"
                        onClick={() => void handleReviewException(ex.id, 'ACCEPTED')}
                      >
                        {isArabic ? 'قبول (مبرر)' : 'Accept (Justified)'}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void handleReviewException(ex.id, 'ESCALATED')}
                      >
                        {isArabic ? 'تصعيد' : 'Escalate'}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Tab 3: Remote Work Requests */}
      {activeTab === 'REMOTE_REQUESTS' && (
        <Card className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
                {isArabic ? 'طلبات العمل عن بعد المعلقة' : 'Pending Remote Work Requests'}
              </h2>
              <p className="text-xs text-ink-secondary">
                {isArabic
                  ? 'طلبات موظفي المكاتب للعمل من المنزل أو خارج المكتب'
                  : 'Daily work-from-home requests submitted by office employees'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadExtras()}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>{isArabic ? 'تحديث' : 'Refresh'}</span>
            </Button>
          </div>

          {loadingExtras ? (
            <div className="py-8 text-center text-xs text-ink-muted">
              {isArabic ? 'جارٍ تحميل طلبات العمل عن بُعد...' : 'Loading remote requests...'}
            </div>
          ) : remoteRequests.length === 0 ? (
            <EmptyState
              icon={<Laptop size={20} aria-hidden="true" />}
              title={isArabic ? 'لا توجد طلبات عمل عن بعد معلقة' : 'No pending remote work requests'}
              description={
                isArabic
                  ? 'ستظهر هنا أي طلبات جديدة للعمل عن بُعد بانتظار المراجعة.'
                  : 'New work-from-home requests from office staff will appear here for review.'
              }
            />
          ) : (
            <div className="space-y-3">
              {remoteRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 rounded-xl border border-line bg-surface-subtle/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-xs sm:text-[13px] text-ink-primary tabular-nums">
                        {req.user.fullName} ({req.user.employeeId})
                      </span>
                      <span className="text-xs text-ink-muted font-mono tabular-nums">
                        {req.startDateIso} → {req.endDateIso}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary italic">
                      "{req.reason}"
                    </p>
                  </div>

                  {req.status === 'PENDING' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="primary"
                        size="sm"
                        className="bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-emerald-600"
                        onClick={() => void handleDecideRemote(req.id, 'APPROVED')}
                      >
                        {isArabic ? 'موافقة' : 'Approve'}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void handleDecideRemote(req.id, 'REJECTED')}
                      >
                        {isArabic ? 'رفض' : 'Reject'}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 6-Layer Anti-Spoofing Audit Modal */}
      {selectedPunch && (
        <ModalShell
          open={true}
          onClose={onCloseInspection}
          maxWidthClass="max-w-lg"
          closeLabel={isArabic ? 'إغلاق التقرير' : 'Close audit report'}
          title={
            <span className="flex items-center gap-2.5">
              <span className="p-1.5 rounded-lg bg-brand-600/10 text-brand-600 dark:bg-brand-400/15 dark:text-brand-400">
                <ShieldCheck size={18} aria-hidden="true" />
              </span>
              <span>
                {isArabic ? 'فحص تدقيق مكافحة التزييف (6 طبقات)' : '6-Layer Anti-Spoofing Audit'}
              </span>
            </span>
          }
          subtitle={
            <span className="font-mono tabular-nums">
              {selectedPunch.employeeName} ({selectedPunch.employeeId})
            </span>
          }
          footer={
            <div className="flex justify-end">
              <Button variant="navy" size="md" onClick={onCloseInspection}>
                {isArabic ? 'إغلاق التقرير' : 'Close Audit Record'}
              </Button>
            </div>
          }
        >
          <div className="space-y-2.5">
            {/* Layer 1: Mock Location */}
            <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <MapPin size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-ink-primary block truncate">
                    {isArabic
                      ? 'الطبقة 1: كشف الموقع الوهمي'
                      : 'Layer 1: Mock Location Provider'}
                  </span>
                  <span className="text-xs text-ink-secondary block">
                    {isArabic
                      ? 'فحص تطبيقات تزييف الموقع (Fake GPS)'
                      : 'OS-level isFromMockProvider flag'}
                  </span>
                </div>
              </div>
              {!selectedPunch.isMockLocation ? (
                <Badge tone="success" className="gap-1 shrink-0">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{isArabic ? 'سليم' : 'PASS'}</span>
                </Badge>
              ) : (
                <Badge tone="danger" className="gap-1 shrink-0">
                  <XCircle size={13} aria-hidden="true" />
                  <span>{isArabic ? 'تزييف' : 'MOCK'}</span>
                </Badge>
              )}
            </div>

            {/* Layer 2: GPS Accuracy */}
            <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Radio size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-ink-primary block truncate">
                    {isArabic
                      ? 'الطبقة 2: دقة إشارة الـ GPS (≤ 50م)'
                      : 'Layer 2: GPS Accuracy Radius (≤ 50m)'}
                  </span>
                  <span className="text-xs text-ink-secondary block tabular-nums">
                    {isArabic ? 'نصف القطر المسجل:' : 'Recorded radius:'} ±
                    {selectedPunch.accuracyMeters.toFixed(1)}m
                  </span>
                </div>
              </div>
              {selectedPunch.accuracyMeters <= 50 ? (
                <Badge tone="success" className="gap-1 shrink-0">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{isArabic ? 'سليم' : 'PASS'}</span>
                </Badge>
              ) : (
                <Badge tone="danger" className="gap-1 shrink-0">
                  <XCircle size={13} aria-hidden="true" />
                  <span>{isArabic ? 'ضعيف' : 'WEAK'}</span>
                </Badge>
              )}
            </div>

            {/* Layer 3: NTP Synchronization (Honest state derived from flags/sync/status) */}
            {(() => {
              const ntp = getNtpLayerState(selectedPunch);
              return (
                <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Clock size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-ink-primary block truncate">
                        {isArabic
                          ? 'الطبقة 3: تزامن ساعة الخادم (NTP)'
                          : 'Layer 3: Server NTP Synchronization'}
                      </span>
                      <span className="text-xs text-ink-secondary block">
                        {ntp.detail}
                      </span>
                    </div>
                  </div>
                  <Badge tone={ntp.tone} className="gap-1 shrink-0">
                    {ntp.tone === 'success' ? (
                      <CheckCircle2 size={13} aria-hidden="true" />
                    ) : ntp.tone === 'warning' ? (
                      <AlertTriangle size={13} aria-hidden="true" />
                    ) : (
                      <XCircle size={13} aria-hidden="true" />
                    )}
                    <span>{ntp.label}</span>
                  </Badge>
                </div>
              );
            })()}

            {/* Layer 4: Root / Jailbreak Detection */}
            <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Cpu size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-ink-primary block truncate">
                    {isArabic
                      ? 'الطبقة 4: سلامة نظام التشغيل'
                      : 'Layer 4: Operating System Integrity'}
                  </span>
                  <span className="text-xs text-ink-secondary block">
                    {isArabic
                      ? 'فحص كسر الحماية (Root / Jailbreak)'
                      : 'Root / Magisk / Jailbreak detection'}
                  </span>
                </div>
              </div>
              {!selectedPunch.isDeviceRooted ? (
                <Badge tone="success" className="gap-1 shrink-0">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{isArabic ? 'سليم' : 'PASS'}</span>
                </Badge>
              ) : (
                <Badge tone="danger" className="gap-1 shrink-0">
                  <XCircle size={13} aria-hidden="true" />
                  <span>{isArabic ? 'مخترق' : 'ROOTED'}</span>
                </Badge>
              )}
            </div>

            {/* Layer 5: Office Geofence (Dynamic branch radius) */}
            <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Radio size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-ink-primary block truncate tabular-nums">
                    {isArabic
                      ? `الطبقة 5: النطاق الجغرافي للفرع (≤ ${branchRadiusMeters}م)`
                      : `Layer 5: Office Geofence Radius (≤ ${branchRadiusMeters}m)`}
                  </span>
                  <span className="text-xs text-ink-secondary block tabular-nums">
                    {isArabic ? 'المسافة عن المركز:' : 'Distance from branch center:'}{' '}
                    {selectedPunch.distanceMeters}m
                  </span>
                </div>
              </div>
              {isGeofencePassed ? (
                <Badge tone="success" className="gap-1 shrink-0">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{isArabic ? 'سليم' : 'PASS'}</span>
                </Badge>
              ) : (
                <Badge tone="danger" className="gap-1 shrink-0">
                  <XCircle size={13} aria-hidden="true" />
                  <span>{isArabic ? 'خارج النطاق' : 'OUTSIDE'}</span>
                </Badge>
              )}
            </div>

            {/* Layer 6: Biometric Verification */}
            <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Fingerprint size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-ink-primary block truncate">
                    {isArabic
                      ? 'الطبقة 6: التحقق الحيوي (Face ID / البصمة)'
                      : 'Layer 6: Biometric Liveness Confirmation'}
                  </span>
                  <span className="text-xs text-ink-secondary block">
                    {isArabic
                      ? 'تأكيد الهوية البيومترية للموظف'
                      : 'Face ID / Fingerprint prompt passed'}
                  </span>
                </div>
              </div>
              {selectedPunch.biometricVerified ? (
                <Badge tone="success" className="gap-1 shrink-0">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  <span>{isArabic ? 'سليم' : 'PASS'}</span>
                </Badge>
              ) : (
                <Badge tone="danger" className="gap-1 shrink-0">
                  <XCircle size={13} aria-hidden="true" />
                  <span>{isArabic ? 'فشل' : 'FAILED'}</span>
                </Badge>
              )}
            </div>

            {/* Layer 7: Device Attestation (Phase B) */}
            {selectedPunch.attestationStatus && (
              <div className="p-3 rounded-xl bg-surface-subtle/60 border border-line flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <Cpu size={16} className="text-ink-muted shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-ink-primary block truncate">
                      {isArabic
                        ? 'الطبقة 7: تصديق الجهاز (مفتاح HMAC)'
                        : 'Layer 7: Device Attestation (HMAC device key)'}
                    </span>
                    <span className="text-xs text-ink-secondary block">
                      {selectedPunch.attestationReason ||
                        (isArabic
                          ? 'الخادم أعاد حساب توقيع البصمة بمفتاح هذا الجهاز'
                          : 'Server recomputed the punch signature with the enrolled device key')}
                    </span>
                  </div>
                </div>
                {renderAttestationBadge(selectedPunch)}
              </div>
            )}
          </div>
        </ModalShell>
      )}

      {/* Tab 4: Shifts */}
      {activeTab === 'SHIFTS' && (
        <Card padding="md" className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-end gap-3">
            <FormField
              label={isArabic ? 'اسم الوردية' : 'Shift Name'}
              htmlFor="shift-name-input"
              className="lg:col-span-1"
            >
              <input
                id="shift-name-input"
                type="text"
                value={shiftName}
                onChange={(e) => setShiftName(e.target.value)}
                placeholder={isArabic ? 'اسم الوردية' : 'Shift name (e.g. Morning Core)'}
                aria-label={isArabic ? 'اسم الوردية' : 'Shift name'}
                className={inputClassName}
              />
            </FormField>

            <FormField
              label={isArabic ? 'وقت البدء' : 'Start Time'}
              htmlFor="shift-start-input"
            >
              <input
                id="shift-start-input"
                type="time"
                value={shiftStart}
                onChange={(e) => setShiftStart(e.target.value)}
                aria-label={isArabic ? 'وقت بدء الوردية' : 'Shift start time'}
                className={cn(inputClassName, 'tabular-nums')}
              />
            </FormField>

            <FormField
              label={isArabic ? 'وقت الانتهاء' : 'End Time'}
              htmlFor="shift-end-input"
            >
              <input
                id="shift-end-input"
                type="time"
                value={shiftEnd}
                onChange={(e) => setShiftEnd(e.target.value)}
                aria-label={isArabic ? 'وقت انتهاء الوردية' : 'Shift end time'}
                className={cn(inputClassName, 'tabular-nums')}
              />
            </FormField>

            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={!shiftName.trim()}
              onClick={async () => {
                if (!shiftName.trim()) return;
                try {
                  const created = await createShift({
                    name: shiftName.trim(),
                    startTime: shiftStart,
                    endTime: shiftEnd,
                    graceMinutes: 15,
                    overtimeThresholdMinutes: 30,
                  });
                  setShiftName('');
                  const shiftsSeq = ++shiftsSeqRef.current;
                  const updatedShifts = await Promise.resolve(listShifts()).then((rows) =>
                    Array.isArray(rows) ? rows : [],
                  );
                  if (shiftsSeqRef.current === shiftsSeq) {
                    setShifts(updatedShifts);
                  }
                  if (created?.id) {
                    setAssignShiftId((prev) => (prev ? prev : created.id));
                  }
                  setFeedbackMsg({ text: isArabic ? 'تم إنشاء الوردية.' : 'Shift created.', type: 'success' });
                } catch (err: any) {
                  setFeedbackMsg({ text: err?.message || 'Failed to create shift.', type: 'error' });
                }
              }}
            >
              {isArabic ? 'إضافة وردية' : 'Create Shift'}
            </Button>
          </div>

          {/* Assign Shift to Employee */}
          <div className="pt-4 border-t border-line space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
              {isArabic ? 'تعيين وردية لموظف' : 'Assign Shift to Employee'}
            </h3>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                aria-label={isArabic ? 'اختر الموظف' : 'Select employee'}
                className={cn(selectClassName, 'min-w-[200px]')}
              >
                <option value="">{isArabic ? 'اختر الموظف...' : 'Select employee...'}</option>
                {shiftEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.firstName} {emp.lastName} ({emp.employeeId})
                  </option>
                ))}
              </select>
              <select
                value={assignShiftId}
                onChange={(e) => setAssignShiftId(e.target.value)}
                aria-label={isArabic ? 'اختر الوردية' : 'Select shift'}
                className={cn(selectClassName, 'min-w-[180px]')}
              >
                <option value="">{isArabic ? 'اختر الوردية...' : 'Select shift...'}</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="navy"
                size="md"
                disabled={!assignUserId || !assignShiftId}
                onClick={async () => {
                  if (!assignUserId || !assignShiftId) return;
                  try {
                    await assignShift(assignUserId, assignShiftId);
                    const shiftsSeq = ++shiftsSeqRef.current;
                    const updatedShifts = await Promise.resolve(listShifts()).then((rows) =>
                      Array.isArray(rows) ? rows : [],
                    );
                    if (shiftsSeqRef.current === shiftsSeq) {
                      setShifts(updatedShifts);
                    }
                    setFeedbackMsg({
                      text: isArabic
                        ? 'تم تعيين الوردية للموظف بنجاح.'
                        : 'Shift assigned to employee.',
                      type: 'success',
                    });
                  } catch (err: any) {
                    setFeedbackMsg({
                      text: err?.message || 'Failed to assign shift.',
                      type: 'error',
                    });
                  }
                }}
              >
                {isArabic ? 'تعيين الوردية' : 'Assign Shift'}
              </Button>
            </div>
          </div>

          {shifts.length === 0 ? (
            <EmptyState
              icon={<Clock size={20} aria-hidden="true" />}
              title={isArabic ? 'لا توجد ورديات مسجلة' : 'No shifts configured yet'}
              description={
                isArabic
                  ? 'أنشئ وردية جديدة أعلاه لتعيينها للموظفين.'
                  : 'Create a shift schedule above to begin assigning working hours to staff.'
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {shifts.map((s) => (
                <div key={s.id} className="rounded-xl border border-line bg-surface-subtle/40 p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-ink-primary flex items-center justify-between gap-2">
                    <span className="truncate">{s.name}</span>
                    {s.isDefault && <Badge tone="brand">{isArabic ? 'افتراضي' : 'Default'}</Badge>}
                  </div>
                  <div className="text-ink-secondary font-mono tabular-nums">
                    {s.startTime} – {s.endTime}
                  </div>
                  <div className="text-ink-muted tabular-nums">
                    {isArabic
                      ? `فترة السماح: ${s.graceMinutes}د · الإضافي: ${s.overtimeThresholdMinutes}د`
                      : `Grace: ${s.graceMinutes}m · OT: ${s.overtimeThresholdMinutes}m`}
                    {typeof s._count?.assignments === 'number'
                      ? isArabic
                        ? ` · ${s._count.assignments} معيّن`
                        : ` · ${s._count.assignments} assigned`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
