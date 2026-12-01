import React, { useId, useState } from 'react';
import type { AdminBranch, AdminEmployee } from '../data/mockAdminData';
import { applyEmploymentChange } from '../api/employeesApi';
import { getStoredAdminSession } from '../api/adminSession';
import { DrawerShell } from './ui/DrawerShell';
import { Button } from './ui/Button';
import { FormField, inputClassName, selectClassName, textareaClassName } from './ui/FormControls';
import { cn } from './ui/cn';
import { useToast } from './ui/ToastProvider';

type ChangeType =
  | 'TRANSFER'
  | 'PROMOTION'
  | 'SALARY'
  | 'ROLE'
  | 'MANAGER'
  | 'REMOTE_ELIGIBILITY';

interface EmploymentChangeDrawerProps {
  employee: AdminEmployee;
  branches: AdminBranch[];
  managers: AdminEmployee[];
  isArabic: boolean;
  onClose: () => void;
  onApplied: () => Promise<void> | void;
}

const NO_MANAGER = '__none__';

const CHANGE_TYPES: ChangeType[] = [
  'TRANSFER',
  'PROMOTION',
  'SALARY',
  'ROLE',
  'MANAGER',
  'REMOTE_ELIGIBILITY',
];

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function typeLabel(type: ChangeType, isArabic: boolean): string {
  const labels: Record<ChangeType, { en: string; ar: string }> = {
    TRANSFER: { en: 'Branch transfer', ar: 'نقل بين الفروع' },
    PROMOTION: { en: 'Promotion', ar: 'ترقية' },
    SALARY: { en: 'Salary adjustment', ar: 'تعديل الراتب' },
    ROLE: { en: 'Role change', ar: 'تغيير الصلاحية' },
    MANAGER: { en: 'Reporting manager', ar: 'تغيير المدير' },
    REMOTE_ELIGIBILITY: { en: 'Remote eligibility', ar: 'أهلية العمل عن بُعد' },
  };
  return isArabic ? labels[type].ar : labels[type].en;
}

export const EmploymentChangeDrawer: React.FC<EmploymentChangeDrawerProps> = ({
  employee,
  branches,
  managers,
  isArabic,
  onClose,
  onApplied,
}) => {
  const formId = useId();
  const toast = useToast();
  const storedRole = getStoredAdminSession()?.user.role;
  // A non-SUPER_ADMIN actor must not be able to touch a SUPER_ADMIN target's role: the
  // server only refuses to remove the last active one, so a mid-tier demotion succeeds.
  const canChangeTargetRole = !(
    employee.role === 'SUPER_ADMIN' && storedRole !== 'SUPER_ADMIN'
  );
  const changeTypes: ChangeType[] = canChangeTargetRole
    ? CHANGE_TYPES
    : CHANGE_TYPES.filter((option) => option !== 'ROLE');

  const [type, setType] = useState<ChangeType>('TRANSFER');
  const [effectiveDate, setEffectiveDate] = useState(localToday());
  const [reason, setReason] = useState('');
  const [branchId, setBranchId] = useState(employee.branchId ?? '');
  const [jobTitle, setJobTitle] = useState(employee.jobTitle);
  const [basicSalarySar, setBasicSalarySar] = useState(String(employee.basicSalarySar));
  const [housingAllowanceSar, setHousingAllowanceSar] = useState(
    String(employee.housingAllowanceSar),
  );
  const [transportAllowanceSar, setTransportAllowanceSar] = useState(
    String(employee.transportAllowanceSar),
  );
  const [role, setRole] = useState<AdminEmployee['role']>(employee.role);
  const [managerId, setManagerId] = useState(employee.managerId ?? NO_MANAGER);
  const [isRemoteAllowed, setIsRemoteAllowed] = useState(employee.isRemoteAllowed ?? false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  const today = localToday();
  const canAssignSuperAdmin = storedRole === 'SUPER_ADMIN';
  const roleOptions: AdminEmployee['role'][] = canAssignSuperAdmin
    ? ['EMPLOYEE', 'MANAGER', 'HR_ADMIN', 'SUPER_ADMIN']
    : ['EMPLOYEE', 'MANAGER', 'HR_ADMIN'];

  const validate = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3 || trimmedReason.length > 300) {
      errors.reason = isArabic
        ? 'السبب مطلوب بين 3 و300 حرف.'
        : 'Reason must be between 3 and 300 characters.';
    }
    if (!effectiveDate) {
      errors.effectiveDate = isArabic ? 'تاريخ السريان مطلوب.' : 'An effective date is required.';
    } else if (effectiveDate > today) {
      errors.effectiveDate = isArabic
        ? 'لا يمكن أن يكون تاريخ السريان في المستقبل.'
        : 'The effective date cannot be in the future.';
    }
    if (type === 'TRANSFER' && !branchId) {
      errors.branchId = isArabic ? 'اختر الفرع الجديد.' : 'Select the destination branch.';
    }
    if (type === 'PROMOTION' && (jobTitle.trim().length < 2 || jobTitle.trim().length > 120)) {
      errors.jobTitle = isArabic
        ? 'المسمى الوظيفي مطلوب بين 2 و120 حرف.'
        : 'Job title must be between 2 and 120 characters.';
    }
    if (type === 'SALARY') {
      const amounts = [basicSalarySar, housingAllowanceSar, transportAllowanceSar];
      if (amounts.some((amount) => amount.trim() === '' || Number(amount) < 0 || Number.isNaN(Number(amount)))) {
        errors.salary = isArabic
          ? 'يجب أن تكون جميع مبالغ الراتب صفراً أو أكثر.'
          : 'All salary amounts must be zero or more.';
      }
    }
    return errors;
  };

  const buildPayload = (): Record<string, unknown> => {
    const base = { type, effectiveDate, reason: reason.trim() };
    switch (type) {
      case 'TRANSFER':
        return { ...base, branchId };
      case 'PROMOTION':
        return { ...base, jobTitle: jobTitle.trim() };
      case 'SALARY':
        return {
          ...base,
          basicSalarySar: Number(basicSalarySar),
          housingAllowanceSar: Number(housingAllowanceSar),
          transportAllowanceSar: Number(transportAllowanceSar),
        };
      case 'ROLE':
        return { ...base, role };
      case 'MANAGER':
        return { ...base, managerId: managerId === NO_MANAGER ? null : managerId };
      case 'REMOTE_ELIGIBILITY':
        return { ...base, isRemoteAllowed };
      default:
        return base;
    }
  };

  const applyChange = async () => {
    setPending(true);
    try {
      await applyEmploymentChange(employee.id, buildPayload());
      await onApplied();
      toast.success(
        isArabic ? 'تم تطبيق تغيير التوظيف.' : 'Employment change applied.',
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : isArabic
            ? 'تعذر تطبيق التغيير.'
            : 'Unable to apply the change.',
      );
    } finally {
      setPending(false);
    }
  };

  // Two-step flow: the first submit validates and shows a review summary;
  // only the explicit Confirm on that summary applies the change.
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (confirming) {
      await applyChange();
      return;
    }
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setConfirming(true);
  };

  const branchName = (id: string | null | undefined): string => {
    if (!id) return isArabic ? 'بدون فرع' : 'Unassigned';
    const branch = branches.find((b) => b.id === id);
    return branch ? (isArabic ? branch.nameAr : branch.name) : id;
  };
  const managerName = (id: string | null | undefined): string => {
    if (!id || id === NO_MANAGER) return isArabic ? 'بدون مدير' : 'No manager';
    return managers.find((m) => m.id === id)?.name ?? id;
  };
  const summaryRows: Array<{ label: string; from: string; to: string }> = [];
  if (type === 'TRANSFER') {
    summaryRows.push({
      label: isArabic ? 'الفرع' : 'Branch',
      from: branchName(employee.branchId),
      to: branchName(branchId),
    });
  }
  if (type === 'PROMOTION') {
    summaryRows.push({
      label: isArabic ? 'المسمى الوظيفي' : 'Job title',
      from: employee.jobTitle,
      to: jobTitle.trim(),
    });
  }
  if (type === 'SALARY') {
    summaryRows.push(
      {
        label: isArabic ? 'الراتب الأساسي (ر.س)' : 'Basic salary (SAR)',
        from: employee.basicSalarySar.toLocaleString(),
        to: Number(basicSalarySar).toLocaleString(),
      },
      {
        label: isArabic ? 'بدل السكن (ر.س)' : 'Housing allowance (SAR)',
        from: employee.housingAllowanceSar.toLocaleString(),
        to: Number(housingAllowanceSar).toLocaleString(),
      },
      {
        label: isArabic ? 'بدل النقل (ر.س)' : 'Transport allowance (SAR)',
        from: employee.transportAllowanceSar.toLocaleString(),
        to: Number(transportAllowanceSar).toLocaleString(),
      },
    );
  }
  if (type === 'ROLE') {
    summaryRows.push({
      label: isArabic ? 'الصلاحية' : 'Role',
      from: employee.role,
      to: role,
    });
  }
  if (type === 'MANAGER') {
    summaryRows.push({
      label: isArabic ? 'المدير المباشر' : 'Reporting manager',
      from: managerName(employee.managerId),
      to: managerName(managerId),
    });
  }
  if (type === 'REMOTE_ELIGIBILITY') {
    summaryRows.push({
      label: isArabic ? 'العمل عن بُعد' : 'Remote work',
      from: employee.isRemoteAllowed
        ? isArabic
          ? 'مسموح'
          : 'Allowed'
        : isArabic
          ? 'غير مسموح'
          : 'Not allowed',
      to: isRemoteAllowed
        ? isArabic
          ? 'مسموح'
          : 'Allowed'
        : isArabic
          ? 'غير مسموح'
          : 'Not allowed',
    });
  }

  return (
    <DrawerShell
      open={true}
      onClose={onClose}
      widthClass="max-w-lg"
      closeLabel={isArabic ? 'إغلاق لوحة التغيير' : 'Close change panel'}
      title={
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-brand-500" aria-hidden="true" />
          <span>{isArabic ? 'تغيير بيانات التوظيف' : 'Employment change'}</span>
        </span>
      }
      subtitle={
        <span className="tabular-nums">
          {employee.name} • {employee.employeeId}
        </span>
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          {confirming ? (
            <Button
              variant="outline"
              size="md"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              {isArabic ? 'رجوع' : 'Back'}
            </Button>
          ) : (
            <Button variant="outline" size="md" onClick={onClose} disabled={pending}>
              {isArabic ? 'إلغاء' : 'Cancel'}
            </Button>
          )}
          <Button type="submit" form={formId} variant="primary" size="md" loading={pending}>
            {pending
              ? isArabic
                ? 'جارٍ التطبيق…'
                : 'Applying…'
              : confirming
                ? isArabic
                  ? 'تأكيد التغيير'
                  : 'Confirm change'
                : isArabic
                  ? 'مراجعة التغيير'
                  : 'Review change'}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {confirming ? (
          <div className="space-y-3">
            <p className="text-xs text-ink-secondary">
              {isArabic
                ? 'راجع ملخص التغيير قبل التأكيد. لن يُطبَّق أي شيء حتى تضغط «تأكيد التغيير».'
                : 'Review this change before confirming. Nothing is applied until you press Confirm change.'}
            </p>
            <dl className="divide-y divide-line rounded-xl border border-line">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <dt className="font-medium text-ink-secondary">
                  {isArabic ? 'نوع التغيير' : 'Change type'}
                </dt>
                <dd className="font-semibold text-ink-primary">{typeLabel(type, isArabic)}</dd>
              </div>
              {summaryRows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <dt className="font-medium text-ink-secondary">{row.label}</dt>
                  <dd className="font-semibold text-ink-primary tabular-nums">
                    {row.from} → {row.to}
                  </dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <dt className="font-medium text-ink-secondary">
                  {isArabic ? 'تاريخ السريان' : 'Effective date'}
                </dt>
                <dd className="font-semibold text-ink-primary tabular-nums">{effectiveDate}</dd>
              </div>
              <div className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                <dt className="font-medium text-ink-secondary">{isArabic ? 'السبب' : 'Reason'}</dt>
                <dd className="max-w-[60%] text-end font-semibold text-ink-primary">
                  {reason.trim()}
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <>
        <FormField label={isArabic ? 'نوع التغيير' : 'Change type'} htmlFor="change-type">
          <select
            id="change-type"
            value={type}
            onChange={(event) => {
              const nextType = event.target.value as ChangeType;
              if (nextType === 'ROLE' && !canChangeTargetRole) return;
              setType(nextType);
              setFieldErrors({});
            }}
            className={cn(selectClassName, 'w-full')}
          >
            {changeTypes.map((option) => (
              <option key={option} value={option}>
                {typeLabel(option, isArabic)}
              </option>
            ))}
          </select>
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label={isArabic ? 'تاريخ السريان' : 'Effective date'}
            htmlFor="change-date"
            error={fieldErrors.effectiveDate}
          >
            <input
              id="change-date"
              type="date"
              value={effectiveDate}
              max={today}
              aria-invalid={Boolean(fieldErrors.effectiveDate) || undefined}
              onChange={(event) => setEffectiveDate(event.target.value)}
              className={cn(inputClassName, 'tabular-nums')}
            />
          </FormField>

          <FormField
            label={isArabic ? 'السبب' : 'Reason'}
            htmlFor="change-reason"
            required
            error={fieldErrors.reason}
            hint={`${reason.trim().length}/300`}
          >
            <textarea
              id="change-reason"
              value={reason}
              rows={2}
              maxLength={300}
              aria-invalid={Boolean(fieldErrors.reason) || undefined}
              onChange={(event) => setReason(event.target.value)}
              className={textareaClassName}
              placeholder={
                isArabic
                  ? 'اذكر سبب التغيير (3–300 حرف)'
                  : 'Record why this change is happening (3–300 characters)'
              }
            />
          </FormField>
        </div>

        {type === 'TRANSFER' && (
          <FormField
            label={isArabic ? 'الفرع الجديد' : 'Destination branch'}
            htmlFor="change-branch"
            error={fieldErrors.branchId}
          >
            <select
              id="change-branch"
              value={branchId}
              aria-invalid={Boolean(fieldErrors.branchId) || undefined}
              onChange={(event) => setBranchId(event.target.value)}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="">{isArabic ? 'اختر الفرع' : 'Select a branch'}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {isArabic ? branch.nameAr : branch.name}
                </option>
              ))}
            </select>
          </FormField>
        )}

        {type === 'PROMOTION' && (
          <FormField
            label={isArabic ? 'المسمى الوظيفي الجديد' : 'New job title'}
            htmlFor="change-title"
            error={fieldErrors.jobTitle}
          >
            <input
              id="change-title"
              type="text"
              value={jobTitle}
              maxLength={120}
              aria-invalid={Boolean(fieldErrors.jobTitle) || undefined}
              onChange={(event) => setJobTitle(event.target.value)}
              className={inputClassName}
            />
          </FormField>
        )}

        {type === 'SALARY' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label={isArabic ? 'الأساسي' : 'Basic (SAR)'} htmlFor="change-basic">
              <input
                id="change-basic"
                type="number"
                min={0}
                step="0.01"
                value={basicSalarySar}
                aria-invalid={Boolean(fieldErrors.salary) || undefined}
                onChange={(event) => setBasicSalarySar(event.target.value)}
                className={cn(inputClassName, 'tabular-nums')}
              />
            </FormField>
            <FormField label={isArabic ? 'السكن' : 'Housing (SAR)'} htmlFor="change-housing">
              <input
                id="change-housing"
                type="number"
                min={0}
                step="0.01"
                value={housingAllowanceSar}
                aria-invalid={Boolean(fieldErrors.salary) || undefined}
                onChange={(event) => setHousingAllowanceSar(event.target.value)}
                className={cn(inputClassName, 'tabular-nums')}
              />
            </FormField>
            <FormField label={isArabic ? 'النقل' : 'Transport (SAR)'} htmlFor="change-transport">
              <input
                id="change-transport"
                type="number"
                min={0}
                step="0.01"
                value={transportAllowanceSar}
                aria-invalid={Boolean(fieldErrors.salary) || undefined}
                onChange={(event) => setTransportAllowanceSar(event.target.value)}
                className={cn(inputClassName, 'tabular-nums')}
              />
            </FormField>
            {fieldErrors.salary && (
              <p
                role="alert"
                className="sm:col-span-3 text-[11px] font-medium text-rose-600 dark:text-rose-400"
              >
                {fieldErrors.salary}
              </p>
            )}
          </div>
        )}

        {type === 'ROLE' && (
          <FormField label={isArabic ? 'الصلاحية الجديدة' : 'New role'} htmlFor="change-role">
            <select
              id="change-role"
              value={role}
              onChange={(event) => setRole(event.target.value as AdminEmployee['role'])}
              className={cn(selectClassName, 'w-full')}
            >
              {!roleOptions.includes(role) && (
                <option value={role} disabled>
                  {role}
                </option>
              )}
              {roleOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </FormField>
        )}

        {type === 'MANAGER' && (
          <FormField
            label={isArabic ? 'المدير المباشر' : 'Reporting manager'}
            htmlFor="change-manager"
          >
            <select
              id="change-manager"
              value={managerId}
              onChange={(event) => setManagerId(event.target.value)}
              className={cn(selectClassName, 'w-full')}
            >
              <option value={NO_MANAGER}>{isArabic ? 'بدون مدير' : 'No manager'}</option>
              {managers
                .filter((manager) => manager.id !== employee.id)
                .map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {manager.name}
                  </option>
                ))}
            </select>
          </FormField>
        )}

        {type === 'REMOTE_ELIGIBILITY' && (
          <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/40 px-4 py-3 text-xs font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              checked={isRemoteAllowed}
              onChange={(event) => setIsRemoteAllowed(event.target.checked)}
              className="h-4 w-4 rounded border-line accent-brand-600 dark:accent-brand-400"
            />
            <span>{isArabic ? 'السماح بالعمل عن بُعد' : 'Allow remote work'}</span>
          </label>
        )}
          </>
        )}
      </form>
    </DrawerShell>
  );
};
