import React, { useId, useState } from 'react';
import type { AdminBranch, AdminEmployee } from '../data/mockAdminData';
import type { EmployeeDraft } from '../services/employeeForm';
import { toCreateEmployeePayload, validateEmployeeDraft } from '../services/employeeForm';
import { createEmployee, updateEmployee } from '../api/employeesApi';
import { getStoredAdminSession } from '../api/adminSession';
import { DrawerShell } from './ui/DrawerShell';
import { Button } from './ui/Button';
import { FormField, inputClassName, selectClassName } from './ui/FormControls';
import { cn } from './ui/cn';
import { useToast } from './ui/ToastProvider';

interface EmployeeFormDrawerProps {
  mode: 'create' | 'edit';
  employee?: AdminEmployee;
  branches: AdminBranch[];
  managers: AdminEmployee[];
  isArabic: boolean;
  onClose: () => void;
  onSaved: (temporaryPassword?: string, employeeName?: string) => Promise<void> | void;
}

// `validateEmployeeDraft` returns English copy (pinned by its tests); translate at render.
const ARABIC_VALIDATION_MESSAGES: Record<string, string> = {
  employeeId: 'معرّف الموظف مطلوب.',
  email: 'أدخل بريد عمل صالحًا.',
  firstName: 'الاسم الأول مطلوب.',
  lastName: 'اسم العائلة مطلوب.',
  department: 'القسم مطلوب.',
  jobTitle: 'المسمى الوظيفي مطلوب.',
  basicSalarySar: 'يجب أن يكون الراتب الأساسي صفرًا أو أكثر.',
};

function seedDraft(employee?: AdminEmployee): EmployeeDraft {
  if (!employee) {
    return {
      employeeId: '',
      email: '',
      firstName: '',
      lastName: '',
      department: '',
      jobTitle: '',
      role: 'EMPLOYEE',
      isSaudi: true,
      basicSalarySar: '',
      housingAllowanceSar: '0',
      transportAllowanceSar: '0',
      branchId: '',
      managerId: '',
    };
  }
  const [firstName, ...rest] = employee.name.trim().split(/\s+/);
  return {
    employeeId: employee.employeeId,
    email: employee.email,
    firstName: firstName || '',
    lastName: rest.join(' '),
    department: employee.department,
    jobTitle: employee.jobTitle,
    role: employee.role,
    isSaudi: employee.isSaudi,
    basicSalarySar: String(employee.basicSalarySar),
    housingAllowanceSar: String(employee.housingAllowanceSar),
    transportAllowanceSar: String(employee.transportAllowanceSar),
    branchId: employee.branchId ?? '',
    managerId: employee.managerId ?? '',
  };
}

export const EmployeeFormDrawer: React.FC<EmployeeFormDrawerProps> = ({
  mode,
  employee,
  branches,
  managers,
  isArabic,
  onClose,
  onSaved,
}) => {
  const formId = useId();
  const toast = useToast();
  const [draft, setDraft] = useState<EmployeeDraft>(() => seedDraft(employee));
  const [isRemoteAllowed, setIsRemoteAllowed] = useState(
    employee?.isRemoteAllowed ?? false,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hasValidated, setHasValidated] = useState(false);
  const [pending, setPending] = useState(false);
  const isEdit = mode === 'edit';

  const canAssignSuperAdmin =
    getStoredAdminSession()?.user.role === 'SUPER_ADMIN';
  const roleOptions: EmployeeDraft['role'][] = canAssignSuperAdmin
    ? ['EMPLOYEE', 'MANAGER', 'HR_ADMIN', 'SUPER_ADMIN']
    : ['EMPLOYEE', 'MANAGER', 'HR_ADMIN'];

  const setField = <K extends keyof EmployeeDraft>(key: K, value: EmployeeDraft[K]) => {
    setDraft((current) => {
      const next = { ...current, [key]: value };
      // Once the form has been validated (first submit attempt), keep the
      // error map in lock-step with the CURRENT values: a field that now
      // holds a valid value must never keep showing its old error, and a
      // field edited into an invalid value shows its error immediately.
      if (hasValidated) {
        setErrors(validateEmployeeDraft(next));
      }
      return next;
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setHasValidated(true);
    const nextErrors = validateEmployeeDraft(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      if (isEdit && employee) {
        await updateEmployee(employee.id, {
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
          jobTitle: draft.jobTitle.trim(),
          department: draft.department.trim(),
          isSaudi: draft.isSaudi,
          isRemoteAllowed,
        });
        await onSaved();
        toast.success(
          isArabic ? 'تم تحديث بيانات الموظف.' : 'Employee profile updated.',
        );
      } else {
        const payload = {
          ...toCreateEmployeePayload(draft),
          ...(isRemoteAllowed ? { isRemoteAllowed: true } : {}),
        };
        const result = await createEmployee(payload);
        const createdName = `${result.employee.firstName} ${result.employee.lastName}`.trim();
        await onSaved(result.temporaryPassword, createdName || undefined);
        toast.success(
          isArabic ? 'تم إضافة الموظف.' : 'Employee onboarded.',
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : isArabic
            ? 'تعذر حفظ بيانات الموظف.'
            : 'Unable to save the employee.',
      );
    } finally {
      setPending(false);
    }
  };

  const localizedError = (key: keyof EmployeeDraft): string | null => {
    const message = errors[key];
    if (!message) return null;
    return isArabic ? ARABIC_VALIDATION_MESSAGES[key] ?? message : message;
  };

  const title = isEdit
    ? isArabic
      ? 'تعديل ملف الموظف'
      : 'Edit employee profile'
    : isArabic
      ? 'إضافة موظف جديد'
      : 'Onboard new employee';
  const subtitle = isEdit
    ? isArabic
      ? 'يتم إرسال الاسم والمسمى الوظيفي والقسم فقط. استخدم تغيير التوظيف للفرع أو الراتب أو الصلاحية.'
      : 'Only name, job title and department are sent. Use Employment change for branch, salary or role.'
    : isArabic
      ? 'سيتم إنشاء كلمة مرور مؤقتة تُعرض مرة واحدة.'
      : 'A temporary password will be issued and shown once.';

  return (
    <DrawerShell
      open={true}
      onClose={onClose}
      widthClass="max-w-xl"
      closeLabel={isArabic ? 'إغلاق النموذج' : 'Close form'}
      title={
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-brand-500" aria-hidden="true" />
          <span>{title}</span>
        </span>
      }
      subtitle={subtitle}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="md" onClick={onClose} disabled={pending}>
            {isArabic ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button type="submit" form={formId} variant="primary" size="md" loading={pending}>
            {pending
              ? isArabic
                ? 'جارٍ الحفظ…'
                : 'Saving…'
              : isEdit
                ? isArabic
                  ? 'حفظ التغييرات'
                  : 'Save changes'
                : isArabic
                  ? 'إنشاء الموظف'
                  : 'Create employee'}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label={isArabic ? 'الرقم الوظيفي' : 'Employee ID'}
            htmlFor="emp-id"
            error={localizedError('employeeId')}
          >
            <input
              id="emp-id"
              type="text"
              value={draft.employeeId}
              disabled={isEdit}
              aria-invalid={Boolean(errors.employeeId) || undefined}
              onChange={(event) => setField('employeeId', event.target.value)}
              className={cn(inputClassName, 'tabular-nums')}
              placeholder={isArabic ? 'مثال: EMP-001' : 'e.g. EMP-001'}
            />
          </FormField>

          <FormField
            label={isArabic ? 'البريد الإلكتروني للعمل' : 'Work email'}
            htmlFor="emp-email"
            error={localizedError('email')}
          >
            <input
              id="emp-email"
              type="email"
              value={draft.email}
              disabled={isEdit}
              aria-invalid={Boolean(errors.email) || undefined}
              onChange={(event) => setField('email', event.target.value)}
              className={inputClassName}
              placeholder="name@email.com"
            />
          </FormField>

          <FormField
            label={isArabic ? 'الاسم الأول' : 'First name'}
            htmlFor="emp-first"
            error={localizedError('firstName')}
          >
            <input
              id="emp-first"
              type="text"
              value={draft.firstName}
              aria-invalid={Boolean(errors.firstName) || undefined}
              onChange={(event) => setField('firstName', event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField
            label={isArabic ? 'اسم العائلة' : 'Last name'}
            htmlFor="emp-last"
            error={localizedError('lastName')}
          >
            <input
              id="emp-last"
              type="text"
              value={draft.lastName}
              aria-invalid={Boolean(errors.lastName) || undefined}
              onChange={(event) => setField('lastName', event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField
            label={isArabic ? 'القسم' : 'Department'}
            htmlFor="emp-department"
            error={localizedError('department')}
          >
            <input
              id="emp-department"
              type="text"
              value={draft.department}
              aria-invalid={Boolean(errors.department) || undefined}
              onChange={(event) => setField('department', event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField
            label={isArabic ? 'المسمى الوظيفي' : 'Job title'}
            htmlFor="emp-title"
            error={localizedError('jobTitle')}
          >
            <input
              id="emp-title"
              type="text"
              value={draft.jobTitle}
              aria-invalid={Boolean(errors.jobTitle) || undefined}
              onChange={(event) => setField('jobTitle', event.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField
            label={isArabic ? 'الصلاحية' : 'Role'}
            htmlFor="emp-role"
            hint={
              isEdit
                ? isArabic
                  ? 'غيّر الصلاحية من تغيير التوظيف.'
                  : 'Change the role from Employment change.'
                : undefined
            }
          >
            <select
              id="emp-role"
              value={draft.role}
              disabled={isEdit}
              onChange={(event) => setField('role', event.target.value as EmployeeDraft['role'])}
              className={cn(selectClassName, 'w-full')}
            >
              {!roleOptions.includes(draft.role) && (
                <option value={draft.role} disabled>
                  {draft.role}
                </option>
              )}
              {roleOptions.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={isArabic ? 'الفرع' : 'Branch'} htmlFor="emp-branch">
            <select
              id="emp-branch"
              value={draft.branchId}
              disabled={isEdit}
              onChange={(event) => setField('branchId', event.target.value)}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="">{isArabic ? 'بدون فرع' : 'Unassigned'}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {isArabic ? branch.nameAr : branch.name}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={isArabic ? 'المدير المباشر' : 'Reporting manager'} htmlFor="emp-manager">
            <select
              id="emp-manager"
              value={draft.managerId}
              disabled={isEdit}
              onChange={(event) => setField('managerId', event.target.value)}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="">{isArabic ? 'بدون مدير' : 'No manager'}</option>
              {managers.map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label={isArabic ? 'الراتب الأساسي (ر.س)' : 'Basic salary (SAR)'}
            htmlFor="emp-basic"
            error={localizedError('basicSalarySar')}
          >
            <input
              id="emp-basic"
              type="number"
              min={0}
              step="0.01"
              value={draft.basicSalarySar}
              disabled={isEdit}
              aria-invalid={Boolean(errors.basicSalarySar) || undefined}
              onChange={(event) => setField('basicSalarySar', event.target.value)}
              className={cn(inputClassName, 'tabular-nums')}
            />
          </FormField>

          <FormField
            label={isArabic ? 'بدل السكن (ر.س)' : 'Housing allowance (SAR)'}
            htmlFor="emp-housing"
          >
            <input
              id="emp-housing"
              type="number"
              min={0}
              step="0.01"
              value={draft.housingAllowanceSar}
              disabled={isEdit}
              onChange={(event) => setField('housingAllowanceSar', event.target.value)}
              className={cn(inputClassName, 'tabular-nums')}
            />
          </FormField>

          <FormField
            label={isArabic ? 'بدل النقل (ر.س)' : 'Transport allowance (SAR)'}
            htmlFor="emp-transport"
          >
            <input
              id="emp-transport"
              type="number"
              min={0}
              step="0.01"
              value={draft.transportAllowanceSar}
              disabled={isEdit}
              onChange={(event) => setField('transportAllowanceSar', event.target.value)}
              className={cn(inputClassName, 'tabular-nums')}
            />
          </FormField>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface-subtle/40 px-4 py-3">
          <label className="flex items-center gap-2.5 text-xs font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              checked={draft.isSaudi}
              onChange={(event) => setField('isSaudi', event.target.checked)}
              className="h-4 w-4 rounded border-line accent-brand-600 dark:accent-brand-400"
            />
            <span>
              {isArabic ? 'مواطن سعودي (يُطبق التأمينات)' : 'Saudi citizen (GOSI applies)'}
            </span>
          </label>
          <label className="flex items-center gap-2.5 text-xs font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              checked={isRemoteAllowed}
              onChange={(event) => setIsRemoteAllowed(event.target.checked)}
              className="h-4 w-4 rounded border-line accent-brand-600 dark:accent-brand-400"
            />
            <span>{isArabic ? 'مؤهل للعمل عن بُعد' : 'Remote work eligible'}</span>
          </label>
          {isEdit && (
            <p className="text-xs text-ink-muted">
              {isArabic
                ? 'الراتب والفرع والمدير تُعدّل من خلال تغيير التوظيف.'
                : 'Salary, branch, and reporting manager are changed from Employment change.'}
            </p>
          )}
        </div>
      </form>
    </DrawerShell>
  );
};
