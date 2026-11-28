import React, { useId } from 'react';
import { ShieldCheck } from 'lucide-react';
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

  return (
    <Card padding="md">
      {/* Positional element order inside <form> is pinned by uiStateGuards.test.ts:
          selects[0..2] = Provider, Status, Default Role
          textInputs[0..2] = Domain, Tenant ID, Client ID (followed by Group ID/Name)
          password[0] = Client Secret; checkboxes[0..2] = Enforced, Auto-provision, Allow HR mapping */}
      <form onSubmit={(e) => void onSaveSso(e)} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <h2 className="text-sm sm:text-base font-semibold text-ink-primary flex items-center gap-2">
            <ShieldCheck
              size={16}
              className="text-brand-600 dark:text-brand-400"
              aria-hidden="true"
            />
            <span>{isArabic ? 'إعدادات الدخول الموحد (SSO)' : 'Workspace SSO Configuration'}</span>
          </h2>
          {ssoConfig?.connection.clientSecretMasked && (
            <Badge tone="info" className="font-mono">
              Secret: {ssoConfig.connection.clientSecretMasked}
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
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

        <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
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
        <div className="pt-3 border-t border-line space-y-2.5">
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

        {isOwner && (
          <Button type="submit" variant="primary" size="md" disabled={busy} className="w-full">
            {isArabic ? 'حفظ إعدادات SSO' : 'Save SSO & Mappings'}
          </Button>
        )}
      </form>
    </Card>
  );
};
