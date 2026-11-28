import React, { useId, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AdminEmployee } from '../data/mockAdminData';
import { deactivateEmployee, reactivateEmployee } from '../api/employeesApi';
import { ModalShell } from './ui/ModalShell';
import { Button } from './ui/Button';
import { StateNotice } from './ui/StateNotice';
import { FormField, textareaClassName } from './ui/FormControls';
import { useToast } from './ui/ToastProvider';

interface DeactivateEmployeeDialogProps {
  employee: AdminEmployee;
  isArabic: boolean;
  /** Pending requests waiting on this manager; null/undefined when unknown. */
  pendingApprovals?: number | null;
  onClose: () => void;
  onDone: () => Promise<void> | void;
}

export const DeactivateEmployeeDialog: React.FC<DeactivateEmployeeDialogProps> = ({
  employee,
  isArabic,
  pendingApprovals,
  onClose,
  onDone,
}) => {
  const formId = useId();
  const toast = useToast();
  const isDeactivation = employee.status !== 'INACTIVE';
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const title = isDeactivation
    ? isArabic
      ? 'إلغاء تنشيط الموظف'
      : 'Deactivate employee'
    : isArabic
      ? 'إعادة تنشيط الموظف'
      : 'Reactivate employee';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 3 || trimmed.length > 300) {
      setReasonError(
        isArabic
          ? 'السبب مطلوب بين 3 و300 حرف.'
          : 'Reason must be between 3 and 300 characters.',
      );
      return;
    }
    setReasonError(null);
    setPending(true);
    try {
      if (isDeactivation) {
        await deactivateEmployee(employee.id, trimmed);
      } else {
        await reactivateEmployee(employee.id, trimmed);
      }
      await onDone();
      toast.success(
        isDeactivation
          ? isArabic
            ? 'تم إلغاء تنشيط الموظف.'
            : 'Employee deactivated.'
          : isArabic
            ? 'تم إعادة تنشيط الموظف.'
            : 'Employee reactivated.',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : isArabic
            ? 'تعذر تحديث حالة الموظف.'
            : 'Unable to update the employee status.',
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <ModalShell
      open={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      closeLabel={isArabic ? 'إغلاق مربع الحوار' : 'Close dialog'}
      title={
        <span className="flex items-center gap-2">
          <AlertTriangle
            size={18}
            aria-hidden="true"
            className={
              isDeactivation
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }
          />
          <span>{title}</span>
        </span>
      }
      subtitle={
        <span className="tabular-nums">
          {employee.name} • {employee.employeeId}
        </span>
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="md" onClick={onClose} disabled={pending}>
            {isArabic ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={isDeactivation ? 'danger' : 'primary'}
            size="md"
            loading={pending}
            className={
              !isDeactivation
                ? 'bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-emerald-600'
                : undefined
            }
          >
            {pending
              ? isArabic
                ? 'جارٍ التنفيذ…'
                : 'Working…'
              : isDeactivation
                ? isArabic
                  ? 'تأكيد إلغاء التنشيط'
                  : 'Confirm deactivation'
                : isArabic
                  ? 'تأكيد إعادة التنشيط'
                  : 'Confirm reactivation'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <StateNotice tone={isDeactivation ? 'error' : 'success'} role="status">
          {isDeactivation
            ? isArabic
              ? 'سيتم إلغاء جميع طلبات الإجازة المعلّقة وإنهاء جلسات الموظف النشطة. سيفقد الموظف الوصول فوراً.'
              : 'All pending leave requests will be cancelled and active sessions revoked. The employee loses access immediately.'
            : isArabic
              ? 'سيستعيد الموظف إمكانية تسجيل الدخول. لن تُستعاد طلبات الإجازة الملغاة.'
              : 'The employee regains sign-in access. Previously cancelled leave requests are not restored.'}
        </StateNotice>

        {isDeactivation && typeof pendingApprovals === 'number' && pendingApprovals > 0 && (
          <StateNotice tone="warning">
            <span className="tabular-nums">
              {isArabic
                ? `لدى هذا المدير ${pendingApprovals} طلب موافقة معلّق. ستبقى هذه الطلبات في قائمة الموارد البشرية بعد إلغاء التفعيل.`
                : `This manager has ${pendingApprovals} pending approval(s). Those requests stay in HR's queue after deactivation.`}
            </span>
          </StateNotice>
        )}

        <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <FormField
            label={isArabic ? 'السبب' : 'Reason'}
            htmlFor="status-reason"
            required
            error={reasonError}
            hint={`${reason.trim().length}/300`}
          >
            <textarea
              id="status-reason"
              value={reason}
              rows={3}
              maxLength={300}
              aria-invalid={Boolean(reasonError) || undefined}
              onChange={(event) => setReason(event.target.value)}
              className={textareaClassName}
              placeholder={
                isArabic ? 'اذكر سبب الإجراء (3–300 حرف)' : 'Record the reason (3–300 characters)'
              }
            />
          </FormField>
        </form>
      </div>
    </ModalShell>
  );
};
