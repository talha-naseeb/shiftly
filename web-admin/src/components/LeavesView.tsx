import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Send,
  Paperclip,
  ShieldAlert,
  Calendar,
  UserCheck,
} from 'lucide-react';
import { AdminLeaveItem } from '../data/mockAdminData';
import { PageHeader } from './ui/PageHeader';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import { ModalShell } from './ui/ModalShell';
import { EmptyState, StateNotice } from './ui/StateNotice';
import { fetchCurrentWorkspace } from '../api/workspacesApi';
import { useToast } from './ui/ToastProvider';
import { FormField, textareaClassName } from './ui/FormControls';
import { cn } from './ui/cn';

interface LeavesViewProps {
  isArabic: boolean;
  requests: AdminLeaveItem[];
  onDecision: (
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comments?: string,
    isHrOverride?: boolean,
  ) => Promise<void>;
}

export const LeavesView: React.FC<LeavesViewProps> = ({ isArabic, requests, onDecision }) => {
  // The approval-pipeline copy must reflect the workspace's ACTUAL
  // leaveApprovalPolicy — the same value the Company settings page edits.
  // This banner previously hardcoded "2-Stage", contradicting workspaces
  // set to Manager Approval Only (1-Step).
  const [leavePolicy, setLeavePolicy] = useState<
    'MANAGER_ONLY' | 'MANAGER_THEN_HR' | 'HR_ONLY' | null
  >(null);
  useEffect(() => {
    let cancelled = false;
    fetchCurrentWorkspace()
      .then((current) => {
        if (!cancelled) {
          setLeavePolicy(current.workspace.leaveApprovalPolicy ?? 'MANAGER_ONLY');
        }
      })
      .catch(() => {
        // Policy unknown: the badge falls back to a neutral label rather
        // than claiming a pipeline the workspace may not use.
        if (!cancelled) setLeavePolicy(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [activeTab, setActiveTab] = useState<'PENDING' | 'HISTORY'>('PENDING');
  const toast = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Rejection Dialog State
  const [rejectingItem, setRejectingItem] = useState<AdminLeaveItem | null>(null);
  const [rejectionComments, setRejectionComments] = useState<string>('');

  const handleDecision = async (
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comments?: string,
    isHrOverride?: boolean,
  ) => {
    setPendingId(id);
    try {
      await onDecision(id, decision, comments, isHrOverride);
      if (rejectingItem) {
        setRejectingItem(null);
        setRejectionComments('');
      }
      toast.success(
        decision === 'APPROVED'
          ? isArabic
            ? 'تمت الموافقة على طلب الإجازة.'
            : 'Leave request approved.'
          : isArabic
            ? 'تم رفض طلب الإجازة.'
            : 'Leave request rejected.',
      );
    } catch (requestError) {
      toast.error(
        requestError instanceof Error
          ? requestError.message
          : isArabic
            ? 'تعذر حفظ قرار الإجازة.'
            : 'Unable to save this leave decision.',
      );
    } finally {
      setPendingId(null);
    }
  };

  const isPendingStatus = (status: string) =>
    status === 'PENDING' || status === 'PENDING_MANAGER' || status === 'PENDING_HR';

  const pendingRequests = requests.filter((r) => isPendingStatus(r.status));
  const historyRequests = requests.filter((r) => !isPendingStatus(r.status));
  const displayedRequests = activeTab === 'PENDING' ? pendingRequests : historyRequests;

  const renderStatusBadge = (req: AdminLeaveItem) => {
    if (req.status === 'PENDING_MANAGER' || (req.status === 'PENDING' && req.stage === 'STAGE_1_MANAGER')) {
      return (
        <Badge tone="warning" className="gap-1.5">
          <Clock size={11} aria-hidden="true" />
          <span>{isArabic ? 'المرحلة 1: مراجعة المدير المباشر' : 'Stage 1: Line Manager Review'}</span>
        </Badge>
      );
    }

    if (req.status === 'PENDING_HR' || (req.status === 'PENDING' && req.stage === 'STAGE_2_HR')) {
      return (
        <div className="flex flex-col items-start gap-1">
          <Badge tone="info" className="gap-1.5">
            <UserCheck size={11} aria-hidden="true" />
            <span>{isArabic ? 'المرحلة 2: اعتماد الموارد البشرية' : 'Stage 2: HR Final Approval'}</span>
          </Badge>
          {req.managerReviewedByName && (
            <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold px-1">
              {isArabic ? `✓ تم التأييد من ${req.managerReviewedByName}` : `✓ Endorsed by ${req.managerReviewedByName}`}
            </span>
          )}
          {req.routedDirectlyToHr && (
            <span className="text-xs text-purple-700 dark:text-purple-300 font-semibold px-1">
              {isArabic ? 'تحويل مباشر (بدون مدير مباشر)' : 'Direct to HR (Manager / Executive)'}
            </span>
          )}
        </div>
      );
    }

    if (req.status === 'APPROVED') {
      return (
        <Badge tone="success" className="gap-1.5">
          <CheckCircle2 size={11} aria-hidden="true" />
          <span>{isArabic ? 'معتمد نهائياً' : 'Approved'}</span>
        </Badge>
      );
    }

    if (req.status === 'REJECTED') {
      return (
        <Badge tone="danger" className="gap-1.5">
          <XCircle size={11} aria-hidden="true" />
          <span>{isArabic ? 'مرفوض' : 'Rejected'}</span>
        </Badge>
      );
    }

    if (req.status === 'CANCELLED') {
      return (
        <Badge tone="neutral" className="gap-1.5">
          <XCircle size={11} aria-hidden="true" />
          <span>{isArabic ? 'ملغي من الموظف' : 'Cancelled'}</span>
        </Badge>
      );
    }

    return null;
  };

  const renderDecisionNotes = (req: AdminLeaveItem) => {
    const hasRejection = Boolean(req.rejectionReason?.trim());
    const hasHrNote = Boolean(req.hrComments?.trim() && req.hrComments !== req.rejectionReason);
    const hasManagerNote = Boolean(req.managerComments?.trim());
    if (!hasRejection && !hasHrNote && !hasManagerNote) return null;

    return (
      <div className="mt-1.5 space-y-1 text-xs">
        {hasRejection && (
          <p className="text-rose-700 dark:text-rose-300 font-medium">
            {isArabic ? 'سبب الرفض:' : 'Rejection:'} {req.rejectionReason}
          </p>
        )}
        {hasHrNote && (
          <p className="text-ink-secondary">
            {isArabic ? 'ملاحظات الموارد البشرية:' : 'HR note:'} {req.hrComments}
          </p>
        )}
        {hasManagerNote && (
          <p className="text-ink-secondary">
            {isArabic ? 'ملاحظات المدير:' : 'Manager note:'} {req.managerComments}
          </p>
        )}
      </div>
    );
  };

  const closeRejectionModal = () => {
    if (rejectingItem && pendingId === rejectingItem.id) return;
    setRejectingItem(null);
    setRejectionComments('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isArabic ? 'اعتمادات الإجازات' : 'Leave Approvals'}
        subtitle={
          leavePolicy === 'MANAGER_ONLY'
            ? isArabic
              ? 'مراجعة طلبات الإجازات — الاعتماد على المدير المباشر فقط (خطوة واحدة)'
              : 'Review employee leave requests — manager approval only (1-step)'
            : leavePolicy === 'HR_ONLY'
              ? isArabic
                ? 'مراجعة طلبات الإجازات — الاعتماد على الموارد البشرية فقط (خطوة واحدة)'
                : 'Review employee leave requests — HR approval only (1-step)'
              : isArabic
                ? 'مراجعة طلبات الإجازات عبر خط الموافقات الثنائي (المدير المباشر ثم الموارد البشرية)'
                : 'Review employee leave requests across the 2-stage line manager and HR approval pipeline'
        }
        badge={
          <Badge tone="brand" className="gap-1.5">
            <Send size={11} aria-hidden="true" />
            <span>
              {leavePolicy === 'MANAGER_ONLY'
                ? isArabic
                  ? 'اعتماد المدير فقط (خطوة واحدة) مفعّل'
                  : 'Manager Approval Only (1-Step)'
                : leavePolicy === 'HR_ONLY'
                  ? isArabic
                    ? 'اعتماد الموارد البشرية فقط (خطوة واحدة) مفعّل'
                    : 'HR Approval Only (1-Step)'
                  : leavePolicy === 'MANAGER_THEN_HR'
                    ? isArabic
                      ? 'خط موافقات ثنائي المراحل مفعّل'
                      : '2-Stage Approval Pipeline Active'
                    : isArabic
                      ? 'خط موافقات الإجازات'
                      : 'Leave Approval Pipeline'}
            </span>
          </Badge>
        }
      />

      <StateNotice tone="info">
        {isArabic
          ? 'يطلب الموظفون الإجازات من تطبيق Shiftly للجوال — هذه الصفحة لمراجعة الطلبات واعتمادها فقط.'
          : 'Employees request leave from the Shiftly mobile app — this page is only for reviewing and approving requests.'}
      </StateNotice>

      {/* Tab Filter Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('PENDING')}
            className={cn(
              'min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition-all tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
              activeTab === 'PENDING'
                ? 'bg-brand-navy text-white shadow-sm dark:bg-brand-600'
                : 'bg-surface-card text-ink-secondary border border-line hover:bg-surface-subtle hover:text-ink-primary',
            )}
          >
            {isArabic ? 'الطلبات المعلقة للاعتماد' : 'Pending Approvals Queue'} ({pendingRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('HISTORY')}
            className={cn(
              'min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold transition-all tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
              activeTab === 'HISTORY'
                ? 'bg-brand-navy text-white shadow-sm dark:bg-brand-600'
                : 'bg-surface-card text-ink-secondary border border-line hover:bg-surface-subtle hover:text-ink-primary',
            )}
          >
            {isArabic ? 'سجل القرارات السابقة' : 'Reviewed History'} ({historyRequests.length})
          </button>
        </div>
      </div>

      {/* Requests Container */}
      <Card className="p-4 sm:p-6">
        {displayedRequests.length === 0 ? (
          <EmptyState
            icon={<Calendar size={20} aria-hidden="true" />}
            title={isArabic ? 'لا توجد طلبات في هذه القائمة.' : 'No leave requests in this queue.'}
            description={
              activeTab === 'PENDING'
                ? isArabic
                  ? 'تمت مراجعة جميع طلبات الإجازات المعلقة.'
                  : 'All pending leave requests have been reviewed.'
                : isArabic
                  ? 'سيظهر سجل الطلبات المعتمدة أو المرفوضة هنا.'
                  : 'Approved, rejected, or cancelled leave decisions will appear here.'
            }
          />
        ) : (
          <>
            {/* Mobile Responsive Cards (< md) */}
            <div className="md:hidden space-y-3">
              {displayedRequests.map((req) => (
                <div
                  key={`mobile-leave-${req.id}`}
                  className="p-4 rounded-xl bg-surface-subtle/60 border border-line space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink-primary truncate">
                        {req.employeeName}
                      </p>
                      <p className="text-xs text-ink-secondary tabular-nums truncate">
                        {req.employeeId} • {req.department}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge tone="warning">{req.type}</Badge>
                      {req.isHalfDay && (
                        <Badge tone="info">
                          {isArabic ? 'نصف يوم' : `0.5 Day (${req.halfDayPeriod || 'Day'})`}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-ink-primary font-semibold flex items-center gap-1.5 tabular-nums">
                    <Calendar size={13} className="text-ink-muted shrink-0" aria-hidden="true" />
                    <span>
                      {req.startDate} → {req.endDate} ({req.daysCount} {isArabic ? 'أيام' : 'days'})
                    </span>
                  </div>

                  {req.reason && (
                    <p className="text-xs text-ink-secondary">
                      {req.reason}
                    </p>
                  )}

                  {renderDecisionNotes(req)}

                  {req.attachmentUrl && (
                    <a
                      href={req.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                    >
                      <Paperclip size={12} aria-hidden="true" />
                      <span>{isArabic ? 'عرض المرفق الطبي / الداعم' : 'View Attachment'}</span>
                    </a>
                  )}

                  <div className="pt-2.5 border-t border-line flex flex-col gap-2">
                    {renderStatusBadge(req)}

                    {isPendingStatus(req.status) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {req.status === 'PENDING_MANAGER' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            className="bg-purple-700 hover:bg-purple-800 active:bg-purple-900 focus-visible:ring-purple-600"
                            disabled={pendingId === req.id}
                            onClick={() => void handleDecision(req.id, 'APPROVED', undefined, true)}
                          >
                            {isArabic ? 'اعتماد الموارد البشرية (تجاوز)' : 'HR Override & Approve'}
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            className="bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-emerald-600"
                            disabled={pendingId === req.id}
                            onClick={() => void handleDecision(req.id, 'APPROVED')}
                          >
                            {isArabic ? 'اعتماد نهائي' : 'Final Approve'}
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={pendingId === req.id}
                          onClick={() => setRejectingItem(req)}
                        >
                          {isArabic ? 'رفض' : 'Reject'}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Structured Table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-[13px] border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-ink-muted bg-surface-subtle">
                    <th className="py-3.5 px-4">{isArabic ? 'الموظف' : 'Employee'}</th>
                    <th className="py-3.5 px-4">{isArabic ? 'نوع الإجازة' : 'Leave Type'}</th>
                    <th className="py-3.5 px-4">{isArabic ? 'الفترة' : 'Date Range'}</th>
                    <th className="py-3.5 px-4">{isArabic ? 'المدة' : 'Days'}</th>
                    <th className="py-3.5 px-4">{isArabic ? 'مرحلة الاعتماد' : 'Approval Stage'}</th>
                    <th className="py-3.5 px-4">{isArabic ? 'المرفقات والسبب' : 'Details & Proof'}</th>
                    <th className="py-3.5 px-4 text-end">{isArabic ? 'القرار' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-ink-primary">
                  {displayedRequests.map((req) => (
                    <tr
                      key={req.id}
                      className="hover:bg-surface-subtle/60 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-semibold text-ink-primary">
                            {req.employeeName}
                          </span>
                          <span className="text-xs text-ink-muted tabular-nums">
                            {req.employeeId} • {req.department}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge tone="warning">{req.type}</Badge>
                          {req.isHalfDay && <Badge tone="info">0.5</Badge>}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-ink-primary whitespace-nowrap tabular-nums">
                        {req.startDate} → {req.endDate}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-ink-primary tabular-nums">
                          {req.daysCount} {isArabic ? 'أيام' : 'days'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {renderStatusBadge(req)}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="text-ink-secondary font-medium">
                          {req.reason}
                        </p>
                        {renderDecisionNotes(req)}
                        {req.attachmentUrl && (
                          <a
                            href={req.attachmentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline mt-1"
                          >
                            <Paperclip size={12} aria-hidden="true" />
                            <span>{isArabic ? 'مرفق داعم' : 'Attachment'}</span>
                          </a>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-end">
                        {isPendingStatus(req.status) ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {req.status === 'PENDING_MANAGER' ? (
                              <Button
                                variant="primary"
                                size="sm"
                                className="bg-purple-700 hover:bg-purple-800 active:bg-purple-900 focus-visible:ring-purple-600"
                                disabled={pendingId === req.id}
                                onClick={() => void handleDecision(req.id, 'APPROVED', undefined, true)}
                                title={isArabic ? 'تجاوز مدير الخط والاعتماد كمسؤول موارد بشرية' : 'Approve directly as HR Admin'}
                              >
                                {isArabic ? 'تجاوز واعتماد' : 'HR Override'}
                              </Button>
                            ) : (
                              <Button
                                variant="primary"
                                size="sm"
                                className="bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-emerald-600"
                                disabled={pendingId === req.id}
                                onClick={() => void handleDecision(req.id, 'APPROVED')}
                              >
                                {isArabic ? 'اعتماد' : 'Approve'}
                              </Button>
                            )}
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={pendingId === req.id}
                              onClick={() => setRejectingItem(req)}
                            >
                              {isArabic ? 'رفض' : 'Reject'}
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs font-semibold text-ink-muted">
                            {req.status === 'APPROVED' ? '✓' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Rejection Reason Modal */}
      {rejectingItem && (
        <ModalShell
          open={true}
          onClose={closeRejectionModal}
          maxWidthClass="max-w-md"
          closeLabel={isArabic ? 'إغلاق نافذة الرفض' : 'Close rejection modal'}
          title={
            <span className="flex items-center gap-2 text-rose-700 dark:text-rose-400">
              <ShieldAlert size={18} aria-hidden="true" />
              <span>{isArabic ? 'رفض طلب الإجازة' : 'Reject Leave Request'}</span>
            </span>
          }
          subtitle={
            <span className="tabular-nums">
              {isArabic
                ? `أنت على وشك رفض طلب إجازة ${rejectingItem.employeeName} (${rejectingItem.type} - ${rejectingItem.daysCount} أيام).`
                : `You are rejecting ${rejectingItem.employeeName}'s ${rejectingItem.type} request (${rejectingItem.daysCount} days).`}
            </span>
          }
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="md"
                disabled={pendingId === rejectingItem.id}
                onClick={closeRejectionModal}
              >
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button
                variant="danger"
                size="md"
                disabled={!rejectionComments.trim() || pendingId === rejectingItem.id}
                loading={pendingId === rejectingItem.id}
                onClick={() =>
                  void handleDecision(rejectingItem.id, 'REJECTED', rejectionComments.trim())
                }
              >
                {isArabic ? 'تأكيد الرفض' : 'Confirm Rejection'}
              </Button>
            </div>
          }
        >
          <FormField
            label={isArabic ? 'سبب الرفض' : 'Rejection Reason'}
            htmlFor="leave-rejection-reason"
            required
          >
            <textarea
              id="leave-rejection-reason"
              required
              rows={3}
              value={rejectionComments}
              onChange={(e) => setRejectionComments(e.target.value)}
              placeholder={
                isArabic
                  ? 'سبب الرفض (مثال: ضغط عمل خلال فترة الإصدار، يرجى التنسيق مجدداً)...'
                  : 'Rejection reason (e.g. Schedule conflict with release sprint)...'
              }
              className={textareaClassName}
            />
          </FormField>
        </ModalShell>
      )}
    </div>
  );
};
