import React, { useId, useState } from 'react';
import { CheckCircle2, ListChecks, ShieldCheck } from 'lucide-react';
import { WorkspaceMemberRole, WorkspaceSsoConfigResponse } from '../../api/workspacesApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { FormField, inputClassName, selectClassName } from '../ui/FormControls';
import { cn } from '../ui/cn';

export interface SsoGroupRow {
  providerGroupId: string;
  providerGroupName: string;
  role: WorkspaceMemberRole;
}

interface WorkspaceSsoPanelProps {
  isArabic: boolean;
  isOwner: boolean;
  busy: boolean;
  ssoConfig: WorkspaceSsoConfigResponse | null;
  ssoProvider: 'MICROSOFT' | 'GOOGLE';
  setSsoProvider: (v: 'MICROSOFT' | 'GOOGLE') => void;
  ssoDomain: string;
  setSsoDomain: (v: string) => void;
  ssoStatus: 'NOT_CONFIGURED' | 'DRAFT' | 'VERIFIED' | 'ERROR';
  setSsoStatus: (v: 'NOT_CONFIGURED' | 'DRAFT' | 'VERIFIED' | 'ERROR') => void;
  ssoTenantId: string;
  setSsoTenantId: (v: string) => void;
  ssoClientId: string;
  setSsoClientId: (v: string) => void;
  ssoClientSecret: string;
  setSsoClientSecret: (v: string) => void;
  ssoEnforced: boolean;
  setSsoEnforced: (v: boolean) => void;
  ssoAutoProvision: boolean;
  setSsoAutoProvision: (v: boolean) => void;
  ssoAllowHrMapping: boolean;
  setSsoAllowHrMapping: (v: boolean) => void;
  ssoDefaultRole: WorkspaceMemberRole;
  setSsoDefaultRole: (v: WorkspaceMemberRole) => void;
  groupRows: SsoGroupRow[];
  setGroupRows: React.Dispatch<React.SetStateAction<SsoGroupRow[]>>;
  onSaveSso: (e: React.FormEvent) => Promise<void>;
}

export const WorkspaceSsoPanel: React.FC<WorkspaceSsoPanelProps> = ({
  isArabic,
  isOwner,
  busy,
  ssoConfig,
  ssoProvider,
  setSsoProvider,
  ssoDomain,
  setSsoDomain,
  ssoStatus,
  setSsoStatus,
  ssoTenantId,
  setSsoTenantId,
  ssoClientId,
  setSsoClientId,
  ssoClientSecret,
  setSsoClientSecret,
  ssoEnforced,
  setSsoEnforced,
  ssoAutoProvision,
  setSsoAutoProvision,
  ssoAllowHrMapping,
  setSsoAllowHrMapping,
  ssoDefaultRole,
  setSsoDefaultRole,
  groupRows,
  setGroupRows,
  onSaveSso,
}) => {
  const providerId = useId();
  const domainId = useId();
  const statusId = useId();
  const tenantId = useId();
  const clientId = useId();
  const secretId = useId();
  const defaultRoleId = useId();

  const checkboxClass =
    'h-4 w-4 rounded border-line text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400';
  // Setup-guide completion — derived read-only from the loaded SSO config
  // and the current form values. No API calls, no persistence changes.
  const secretStored = Boolean(ssoConfig?.connection.clientSecretMasked);
  const credentialsDone =
    ssoClientId.trim().length > 0 &&
    (ssoProvider === 'GOOGLE' || ssoTenantId.trim().length > 0);
  const setupSteps: Array<{
    titleEn: string;
    titleAr: string;
    guideEn: string;
    guideAr: string;
    done: boolean;
  }> = [
    {
      titleEn: 'Provider & domain',
      titleAr: 'المزود والنطاق',
      guideEn:
        'Choose Microsoft (Entra ID) or Google Workspace below, and enter the email domain your staff sign in with — e.g. company.com.',
      guideAr:
        'اختر Microsoft (Entra ID) أو Google Workspace بالأسفل، وأدخل نطاق البريد الذي يستخدمه موظفوك لتسجيل الدخول — مثال: company.com.',
      done: ssoDomain.trim().length > 0,
    },
    {
      titleEn: 'App credentials',
      titleAr: 'بيانات التطبيق',
      guideEn:
        ssoProvider === 'GOOGLE'
          ? 'In the Google Cloud Console, create an OAuth client for Shiftly and paste its Client ID below. Tenant ID is a Microsoft concept — leave it empty for Google.'
          : 'In the Microsoft Entra admin centre, open your app registration and copy the Directory (tenant) ID and the Application (client) ID into the fields below.',
      guideAr:
        ssoProvider === 'GOOGLE'
          ? 'في وحدة تحكم Google Cloud، أنشئ عميل OAuth لـ Shiftly والصق معرّف العميل بالأسفل. معرّف المستأجر خاص بـ Microsoft — اتركه فارغاً لـ Google.'
          : 'في مركز إدارة Microsoft Entra، افتح تسجيل التطبيق وانسخ معرّف الدليل (المستأجر) ومعرّف التطبيق (العميل) إلى الحقول بالأسفل.',
      done: credentialsDone,
    },
    {
      titleEn: 'Client secret',
      titleAr: 'المفتاح السري',
      guideEn:
        'Create a client secret in your app registration and paste its value below. It is write-only — after saving, only a masked hint is shown.',
      guideAr:
        'أنشئ مفتاحاً سرياً في تسجيل التطبيق والصق قيمته بالأسفل. المفتاح للكتابة فقط — بعد الحفظ تظهر تلميحة مقنّعة فقط.',
      done: secretStored || ssoClientSecret.trim().length > 0,
    },
    {
      titleEn: 'Group mapping',
      titleAr: 'ربط المجموعات',
      guideEn:
        'Add one row per identity-provider group below: the group ID and name, and the Shiftly role its members receive when they sign in.',
      guideAr:
        'أضف صفاً لكل مجموعة لدى مزود الهوية بالأسفل: معرّف المجموعة واسمها، ودور Shiftly الذي يحصل عليه أعضاؤها عند تسجيل الدخول.',
      done: groupRows.some(
        (row) => row.providerGroupId.trim().length > 0 && row.providerGroupName.trim().length > 0,
      ),
    },
    {
      titleEn: 'Options & activate',
      titleAr: 'الخيارات والتفعيل',
      guideEn:
        'Set the default role, auto-provisioning, and Enforce SSO below, then set Status to VERIFIED and save the configuration to activate.',
      guideAr:
        'عيّن الدور الافتراضي والإنشاء التلقائي وفرض SSO بالأسفل، ثم عيّن الحالة إلى VERIFIED واضغط حفظ إعدادات SSO للتفعيل.',
      done: ssoStatus === 'VERIFIED',
    },
  ];
  const setupDoneCount = setupSteps.filter((step) => step.done).length;
  const firstIncompleteStep = setupSteps.findIndex((step) => !step.done);
  const [ssoStep, setSsoStep] = useState<'guide' | 'credentials' | 'mapping'>('guide');

  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-surface-subtle border border-line">
        {(
          [
            {
              id: 'guide',
              en: `1. Setup Guide (${setupDoneCount}/${setupSteps.length})`,
              ar: `1. دليل الإعداد (${setupDoneCount}/${setupSteps.length})`,
            },
            {
              id: 'credentials',
              en: '2. Provider & Credentials',
              ar: '2. المزود وبيانات التطبيق',
            },
            {
              id: 'mapping',
              en: `3. Policies & Group Mapping (${groupRows.length})`,
              ar: `3. السياسات وربط المجموعات (${groupRows.length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSsoStep(tab.id)}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer',
              ssoStep === tab.id
                ? 'bg-brand-900 dark:bg-brand-600 text-white shadow-sm'
                : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-card',
            )}
          >
            {isArabic ? tab.ar : tab.en}
          </button>
        ))}
      </div>

      <Card padding="md">
        {/* Step 1: Guided setup checklist — presentation only. */}
        <div className={cn(ssoStep !== 'guide' && 'hidden')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-xs font-bold text-ink-primary">
              <ListChecks
                size={14}
                className="text-brand-600 dark:text-brand-400"
                aria-hidden="true"
              />
              <span>{isArabic ? 'دليل إعداد الدخول الموحد' : 'SSO setup guide'}</span>
            </h3>
            <Badge tone={setupDoneCount === setupSteps.length ? 'success' : 'info'}>
              {isArabic
                ? 'اكتمل ' + setupDoneCount + ' من ' + setupSteps.length
                : setupDoneCount + ' of ' + setupSteps.length + ' complete'}
            </Badge>
          </div>
          <ol className="mt-3 space-y-2.5">
            {setupSteps.map((step, idx) => (
              <li key={step.titleEn} className="flex items-start gap-2.5">
                {step.done ? (
                  <CheckCircle2
                    size={16}
                    className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className={cn(
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold',
                      idx === firstIncompleteStep
                        ? 'bg-brand-600 text-white dark:bg-brand-500'
                        : 'border border-line bg-surface-subtle text-ink-muted',
                    )}
                    aria-hidden="true"
                  >
                    {idx + 1}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink-primary">
                    {idx + 1}. {isArabic ? step.titleAr : step.titleEn}
                    {step.done && (
                      <span className="ms-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {isArabic ? 'تم' : 'Done'}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
                    {isArabic ? step.guideAr : step.guideEn}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex justify-end border-t border-line pt-3">
            <Button
              type="button"
              variant="navy"
              size="sm"
              onClick={() => setSsoStep('credentials')}
            >
              {isArabic ? 'التالي: المزود وبيانات التطبيق' : 'Next: Provider & Credentials'}
            </Button>
          </div>
        </div>

        {/* Positional element order inside <form> is pinned by uiStateGuards.test.ts:
            selects[0..2] = Provider, Status, Default Role
            textInputs[0..2] = Domain, Tenant ID, Client ID (followed by Group ID/Name)
            password[0] = Client Secret; checkboxes[0..2] = Enforced, Auto-provision, Allow HR mapping */}
        <form
          onSubmit={(e) => void onSaveSso(e)}
          className={cn('space-y-4', ssoStep === 'guide' && 'hidden')}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <h2 className="text-sm sm:text-base font-semibold text-ink-primary flex items-center gap-2">
              <ShieldCheck
                size={16}
                className="text-brand-600 dark:text-brand-400"
                aria-hidden="true"
              />
              <span>
                {ssoStep === 'mapping'
                  ? isArabic
                    ? 'السياسات وربط مجموعات المزود بالأدوار'
                    : 'SSO Policies & Group Mappings'
                  : isArabic
                    ? 'إعدادات الدخول الموحد (SSO)'
                    : 'Workspace SSO Configuration'}
              </span>
            </h2>
            {ssoConfig?.connection.clientSecretMasked && (
              <Badge tone="info" className="font-mono">
                Secret: {ssoConfig.connection.clientSecretMasked}
              </Badge>
            )}
          </div>

          <div
            className={cn(
              'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5',
              ssoStep !== 'credentials' && 'hidden',
            )}
          >
          <FormField label="Provider" htmlFor={providerId}>
            <select
              id={providerId}
              value={ssoProvider}
              disabled={!isOwner}
              onChange={(e) => setSsoProvider(e.target.value as 'MICROSOFT' | 'GOOGLE')}
              className={cn(selectClassName, 'w-full')}
            >
              <option value="MICROSOFT">MICROSOFT</option>
              <option value="GOOGLE">GOOGLE</option>
            </select>
          </FormField>

          <FormField label="Domain" htmlFor={domainId}>
            <input
              id={domainId}
              type="text"
              disabled={!isOwner}
              value={ssoDomain}
              onChange={(e) => setSsoDomain(e.target.value)}
              placeholder="company.com"
              className={inputClassName}
            />
          </FormField>

          <FormField label="Status" htmlFor={statusId}>
            <select
              id={statusId}
              value={ssoStatus}
              disabled={!isOwner}
              onChange={(e) =>
                setSsoStatus(
                  e.target.value as 'NOT_CONFIGURED' | 'DRAFT' | 'VERIFIED' | 'ERROR',
                )
              }
              className={cn(selectClassName, 'w-full')}
            >
              <option value="NOT_CONFIGURED">NOT_CONFIGURED</option>
              <option value="DRAFT">DRAFT</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="ERROR">ERROR</option>
            </select>
          </FormField>

          <FormField label="Tenant ID" htmlFor={tenantId}>
            <input
              id={tenantId}
              type="text"
              disabled={!isOwner}
              value={ssoTenantId}
              onChange={(e) => setSsoTenantId(e.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField label="Client ID" htmlFor={clientId}>
            <input
              id={clientId}
              type="text"
              disabled={!isOwner}
              value={ssoClientId}
              onChange={(e) => setSsoClientId(e.target.value)}
              className={inputClassName}
            />
          </FormField>

          <FormField label="Client Secret (write-only)" htmlFor={secretId}>
            <input
              id={secretId}
              type="password"
              disabled={!isOwner}
              value={ssoClientSecret}
              onChange={(e) => setSsoClientSecret(e.target.value)}
              placeholder="••••••••••••"
              className={inputClassName}
            />
          </FormField>
        </div>

        <div
          className={cn(
            'flex flex-wrap items-center gap-4 text-xs pt-1',
            ssoStep !== 'mapping' && 'hidden',
          )}
        >
          <label className="inline-flex items-center gap-2 font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              disabled={!isOwner}
              checked={ssoEnforced}
              onChange={(e) => setSsoEnforced(e.target.checked)}
              className={checkboxClass}
            />
            <span>{isArabic ? 'فرض SSO (تعطيل كلمة المرور)' : 'Enforce SSO (disable password)'}</span>
          </label>
          <label className="inline-flex items-center gap-2 font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              disabled={!isOwner}
              checked={ssoAutoProvision}
              onChange={(e) => setSsoAutoProvision(e.target.checked)}
              className={checkboxClass}
            />
            <span>{isArabic ? 'إنشاء العضوية تلقائياً (JIT)' : 'Auto-provision JIT'}</span>
          </label>
          <label className="inline-flex items-center gap-2 font-semibold text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              disabled={!isOwner}
              checked={ssoAllowHrMapping}
              onChange={(e) => setSsoAllowHrMapping(e.target.checked)}
              className={checkboxClass}
            />
            <span>{isArabic ? 'السماح بربط HR_ADMIN' : 'Allow HR_ADMIN group mapping'}</span>
          </label>
          <div className="flex items-center gap-2">
            <label htmlFor={defaultRoleId} className="font-semibold text-ink-secondary">
              Default Role:
            </label>
            <select
              id={defaultRoleId}
              value={ssoDefaultRole}
              disabled={!isOwner}
              onChange={(e) => setSsoDefaultRole(e.target.value as WorkspaceMemberRole)}
              className={selectClassName}
            >
              <option value="EMPLOYEE">EMPLOYEE</option>
              <option value="MANAGER">MANAGER</option>
            </select>
          </div>
        </div>

        {/* Group Mappings */}
        <div
          className={cn(
            'pt-3 border-t border-line space-y-2.5',
            ssoStep !== 'mapping' && 'hidden',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-ink-primary">
              {isArabic ? 'ربط مجموعات المزود بالأدوار' : 'Provider Group → Role Mappings'}
            </h3>
            {isOwner && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setGroupRows((prev) => [
                    ...prev,
                    { providerGroupId: '', providerGroupName: '', role: 'EMPLOYEE' },
                  ])
                }
              >
                + {isArabic ? 'إضافة صف' : 'Add Mapping'}
              </Button>
            )}
          </div>

          {groupRows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                aria-label={`Group ID ${idx + 1}`}
                disabled={!isOwner}
                value={row.providerGroupId}
                onChange={(e) =>
                  setGroupRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, providerGroupId: e.target.value } : item,
                    ),
                  )
                }
                placeholder="Group ID"
                className={inputClassName}
              />
              <input
                type="text"
                aria-label={`Group Name ${idx + 1}`}
                disabled={!isOwner}
                value={row.providerGroupName}
                onChange={(e) =>
                  setGroupRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, providerGroupName: e.target.value } : item,
                    ),
                  )
                }
                placeholder="Group Name"
                className={inputClassName}
              />
              <select
                aria-label={`Group Role ${idx + 1}`}
                disabled={!isOwner}
                value={row.role}
                onChange={(e) =>
                  setGroupRows((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, role: e.target.value as WorkspaceMemberRole } : item,
                    ),
                  )
                }
                className={cn(selectClassName, 'w-full')}
              >
                <option value="EMPLOYEE">EMPLOYEE</option>
                <option value="MANAGER">MANAGER</option>
                {ssoAllowHrMapping && <option value="HR_ADMIN">HR_ADMIN</option>}
              </select>
              {isOwner && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setGroupRows((prev) => prev.filter((_, i) => i !== idx))}
                >
                  {isArabic ? 'حذف' : 'Remove'}
                </Button>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
          {ssoStep === 'credentials' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSsoStep('mapping')}
            >
              {isArabic ? 'التالي: السياسات وربط المجموعات' : 'Next: Policies & Group Mapping'}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSsoStep('credentials')}
            >
              {isArabic ? 'السابق: المزود وبيانات التطبيق' : 'Back: Provider & Credentials'}
            </Button>
          )}
          {isOwner && (
            <Button type="submit" variant="primary" size="md" disabled={busy}>
              {isArabic ? 'حفظ إعدادات SSO' : 'Save SSO & Mappings'}
            </Button>
          )}
        </div>
      </form>
    </Card>
    </div>
  );
};
