import React, { useId } from 'react';
import { Plus } from 'lucide-react';
import { AdminWorkspaceSummary, UserSession } from '../../api/adminSession';
import {
  formatWorkspaceRoleLabel,
  WorkspaceListItem,
} from '../../api/workspacesApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { FormField, inputClassName, selectClassName } from '../ui/FormControls';
import { cn } from '../ui/cn';
import {
  APPROVAL_POLICIES,
  PLAN_LABELS,
  PLANS,
  POLICY_LABELS,
} from './planLabels';

export type OverviewPartition = 'switcher' | 'settings' | 'create';

interface WorkspaceOverviewPanelProps {
  isArabic: boolean;
  isPlatformAdmin: boolean;
  isOwner: boolean;
  canManageAdmin: boolean;
  busy: boolean;
  overviewPartition: OverviewPartition;
  setOverviewPartition: (part: OverviewPartition) => void;
  current: WorkspaceListItem | null;
  activeSession: UserSession;
  workspaces: WorkspaceListItem[];
  onSwitch: (workspaceId: string) => Promise<void>;
  onConvertBusiness: () => Promise<void>;
  onSaveSettings: (e: React.FormEvent) => Promise<void>;
  onCreateWorkspace: (e: React.FormEvent) => Promise<void>;
  wsName: string;
  setWsName: (v: string) => void;
  wsNameAr: string;
  setWsNameAr: (v: string) => void;
  wsCountry: string;
  setWsCountry: (v: string) => void;
  wsTimezone: string;
  setWsTimezone: (v: string) => void;
  wsCurrency: string;
  setWsCurrency: (v: string) => void;
  wsPolicy: NonNullable<AdminWorkspaceSummary['leaveApprovalPolicy']>;
  setWsPolicy: (v: NonNullable<AdminWorkspaceSummary['leaveApprovalPolicy']>) => void;
  wsPlan: AdminWorkspaceSummary['planCode'];
  setWsPlan: (v: AdminWorkspaceSummary['planCode']) => void;
  wsSeats: string;
  setWsSeats: (v: string) => void;
  newWsType: 'BUSINESS' | 'PERSONAL';
  setNewWsType: (v: 'BUSINESS' | 'PERSONAL') => void;
  newWsName: string;
  setNewWsName: (v: string) => void;
  newWsPlan: AdminWorkspaceSummary['planCode'];
  setNewWsPlan: (v: AdminWorkspaceSummary['planCode']) => void;
}

export const WorkspaceOverviewPanel: React.FC<WorkspaceOverviewPanelProps> = ({
  isArabic,
  isPlatformAdmin,
  isOwner,
  canManageAdmin,
  busy,
  overviewPartition,
  setOverviewPartition,
  current,
  activeSession,
  workspaces,
  onSwitch,
  onConvertBusiness,
  onSaveSettings,
  onCreateWorkspace,
  wsName,
  setWsName,
  wsNameAr,
  setWsNameAr,
  wsCountry,
  setWsCountry,
  wsTimezone,
  setWsTimezone,
  wsCurrency,
  setWsCurrency,
  wsPolicy,
  setWsPolicy,
  wsPlan,
  setWsPlan,
  wsSeats,
  setWsSeats,
  newWsType,
  setNewWsType,
  newWsName,
  setNewWsName,
  newWsPlan,
  setNewWsPlan,
}) => {
  const wsNameId = useId();
  const wsNameArId = useId();
  const wsCountryId = useId();
  const wsTimezoneId = useId();
  const wsCurrencyId = useId();
  const wsPolicyId = useId();
  const wsPlanId = useId();
  const wsSeatsId = useId();
  const newWsTypeId = useId();
  const newWsNameId = useId();
  const newWsPlanId = useId();

  return (
    <div className="space-y-4">
      {/* Inner Partition Tabs (Platform Owner only) */}
      {isPlatformAdmin && (
        <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-surface-subtle border border-line">
          {(
            [
              {
                id: 'switcher',
                en: '1. Active & Your Workspaces',
                ar: '1. مساحة العمل النشطة والتبديل',
              },
              {
                id: 'settings',
                en: '2. Workspace Settings & Plan',
                ar: '2. إعدادات مساحة العمل والخطة',
              },
              {
                id: 'create',
                en: '3. Create New Workspace',
                ar: '3. إنشاء مساحة عمل جديدة',
              },
            ] as const
          ).map((part) => {
            const isPartActive = overviewPartition === part.id;
            return (
              <button
                key={part.id}
                type="button"
                onClick={() => setOverviewPartition(part.id)}
                className={cn(
                  'min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
                  isPartActive
                    ? 'bg-brand-navy text-white shadow-sm dark:bg-white/15'
                    : 'text-ink-secondary hover:bg-surface-card hover:text-ink-primary',
                )}
              >
                {isArabic ? part.ar : part.en}
              </button>
            );
          })}
        </div>
      )}

      {/* Partition 1: Active Workspace + Switcher (Platform Owner only) */}
      {isPlatformAdmin && overviewPartition === 'switcher' && (
        <Card padding="md" className="space-y-5">
          {current && (
            <div className="rounded-xl bg-surface-subtle p-4 border border-line space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  {isArabic ? 'مساحة العمل النشطة حالياً' : 'Current Active Workspace'}
                </span>
                <Badge tone="brand">
                  {current.workspace.type} ·{' '}
                  {PLAN_LABELS[current.workspace.planCode] || current.workspace.planCode}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink-primary">{current.workspace.name}</h2>
                <span className="text-xs font-semibold text-ink-secondary">
                  {formatWorkspaceRoleLabel(
                    current.membership.role,
                    current.workspace.type,
                    isArabic,
                  )}
                </span>
              </div>
              <div className="text-xs text-ink-secondary tabular-nums">
                {isArabic
                  ? `المقاعد: ${current.seats.usedSeats} / ${current.seats.seatsPurchased} (نشط ${current.seats.activeMembers}، دعوات معلّقة ${current.seats.pendingInvites})`
                  : `Seats: ${current.seats.usedSeats} / ${current.seats.seatsPurchased} (${current.seats.activeMembers} active, ${current.seats.pendingInvites} pending invites)`}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  ['Payroll', current.entitlements.payroll],
                  ['SSO', current.entitlements.sso],
                  ['Audit', current.entitlements.audit],
                  ['Multi-Branch', current.entitlements.multiBranch],
                  ['Claims & Vault', current.entitlements.claimsVault],
                ].map(([label, enabled]) => (
                  <Badge key={String(label)} tone={enabled ? 'success' : 'neutral'}>
                    {String(label)}
                  </Badge>
                ))}
              </div>
              {current.workspace.type === 'PERSONAL' && isOwner && (
                <div className="pt-2">
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full"
                    onClick={() => void onConvertBusiness()}
                    disabled={busy}
                  >
                    {isArabic ? 'ترقية إلى مساحة عمل للأعمال' : 'Upgrade Personal → Business'}
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                {isArabic ? 'جميع مساحات العمل الخاصة بك' : 'Switch Between Your Workspaces'}
              </h3>
              <button
                type="button"
                onClick={() => setOverviewPartition('create')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 rounded"
              >
                <Plus size={13} aria-hidden="true" />
                <span>{isArabic ? 'إنشاء مساحة جديدة' : 'New Workspace'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {workspaces.map((item) => {
                const isActive = item.workspace.id === current?.workspace.id;
                return (
                  <div
                    key={item.workspace.id}
                    className={cn(
                      'flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors',
                      isActive
                        ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-500/10'
                        : 'border-line bg-surface-card hover:bg-surface-subtle/50',
                    )}
                  >
                    {/* Preserve exact <p> inside <div> whose parentElement holds the Switch button */}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink-primary truncate">
                        {item.workspace.name}
                      </p>
                      <p className="text-xs text-ink-secondary tabular-nums">
                        {formatWorkspaceRoleLabel(
                          item.membership.role,
                          item.workspace.type,
                          isArabic,
                        )}{' '}
                        · {item.workspace.type === 'BUSINESS' ? 'Business' : 'Personal'} ·{' '}
                        {item.seats.usedSeats}/{item.seats.seatsPurchased}{' '}
                        {isArabic ? 'مقاعد' : 'seats'}
                      </p>
                    </div>
                    {isActive ? (
                      <Badge tone="success">{isArabic ? 'نشط' : 'Active'}</Badge>
                    ) : (
                      <Button
                        variant="navy"
                        size="sm"
                        onClick={() => void onSwitch(item.workspace.id)}
                        disabled={busy}
                      >
                        {isArabic ? 'تبديل' : 'Switch'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Partition 2: Workspace / Company Settings */}
      {(!isPlatformAdmin || overviewPartition === 'settings') && (
        <Card padding="md" className="max-w-3xl">
          <form onSubmit={(e) => void onSaveSettings(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
                  {isPlatformAdmin
                    ? isArabic
                      ? 'إعدادات مساحة العمل والخطة'
                      : 'Workspace Settings & Plan'
                    : isArabic
                      ? 'إعدادات الشركة'
                      : 'Company Settings'}
                </h2>
                <p className="text-xs text-ink-secondary">
                  {current?.workspace.name ?? activeSession.workspace?.name}
                </p>
              </div>
              {current && (
                <Badge tone="brand" className="tabular-nums">
                  {PLAN_LABELS[current.workspace.planCode] || current.workspace.planCode} ·{' '}
                  {current.seats.usedSeats}/{current.seats.seatsPurchased}{' '}
                  {isArabic ? 'مقاعد' : 'seats'}
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                label={isArabic ? 'اسم الشركة (EN)' : 'Company Name (EN)'}
                htmlFor={wsNameId}
              >
                <input
                  id={wsNameId}
                  type="text"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <FormField
                label={isArabic ? 'اسم الشركة (AR)' : 'Company Name (AR)'}
                htmlFor={wsNameArId}
              >
                <input
                  id={wsNameArId}
                  type="text"
                  value={wsNameAr}
                  onChange={(e) => setWsNameAr(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <FormField label={isArabic ? 'الدولة' : 'Country'} htmlFor={wsCountryId}>
                <input
                  id={wsCountryId}
                  type="text"
                  value={wsCountry}
                  onChange={(e) => setWsCountry(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <FormField label={isArabic ? 'المنطقة الزمنية' : 'Timezone'} htmlFor={wsTimezoneId}>
                <input
                  id={wsTimezoneId}
                  type="text"
                  value={wsTimezone}
                  onChange={(e) => setWsTimezone(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <FormField label={isArabic ? 'العملة' : 'Currency'} htmlFor={wsCurrencyId}>
                <input
                  id={wsCurrencyId}
                  type="text"
                  value={wsCurrency}
                  onChange={(e) => setWsCurrency(e.target.value)}
                  className={inputClassName}
                />
              </FormField>

              <FormField
                label={isArabic ? 'سياسة اعتماد الإجازات' : 'Leave Approval Policy'}
                htmlFor={wsPolicyId}
              >
                <select
                  id={wsPolicyId}
                  value={wsPolicy}
                  onChange={(e) =>
                    setWsPolicy(
                      e.target.value as NonNullable<AdminWorkspaceSummary['leaveApprovalPolicy']>,
                    )
                  }
                  className={cn(selectClassName, 'w-full')}
                >
                  {APPROVAL_POLICIES.map((p) => (
                    <option key={p} value={p}>
                      {isArabic ? POLICY_LABELS[p]?.ar || p : POLICY_LABELS[p]?.en || p}
                    </option>
                  ))}
                </select>
              </FormField>

              {isPlatformAdmin && (
                <>
                  <FormField
                    label={isArabic ? 'الخطة (تُدار من المنصة)' : 'Plan Tier (Platform Managed)'}
                    htmlFor={wsPlanId}
                  >
                    <select
                      id={wsPlanId}
                      value={wsPlan}
                      disabled={!isOwner}
                      onChange={(e) =>
                        setWsPlan(e.target.value as AdminWorkspaceSummary['planCode'])
                      }
                      className={cn(selectClassName, 'w-full')}
                    >
                      {PLANS.map((plan) => (
                        <option key={plan} value={plan}>
                          {PLAN_LABELS[plan] || plan}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    label={isArabic ? 'المقاعد المشتراة' : 'Seats Purchased'}
                    htmlFor={wsSeatsId}
                  >
                    <input
                      id={wsSeatsId}
                      type="number"
                      min={1}
                      disabled={!isOwner}
                      value={wsSeats}
                      onChange={(e) => setWsSeats(e.target.value)}
                      className={cn(inputClassName, 'tabular-nums')}
                    />
                  </FormField>
                </>
              )}
            </div>

            {canManageAdmin && (
              <div className="pt-1">
                <Button type="submit" variant="primary" size="md" disabled={busy}>
                  {isArabic ? 'حفظ الإعدادات' : 'Save Company Settings'}
                </Button>
              </div>
            )}
          </form>
        </Card>
      )}

      {/* Partition 3: Create New Workspace (Platform Owner only) */}
      {isPlatformAdmin && overviewPartition === 'create' && (
        <Card padding="md" className="max-w-2xl">
          <form onSubmit={(e) => void onCreateWorkspace(e)} className="space-y-4">
            <div className="border-b border-line pb-3">
              <h3 className="text-sm sm:text-base font-semibold text-ink-primary flex items-center gap-1.5">
                <Plus size={16} className="text-brand-600 dark:text-brand-400" aria-hidden="true" />
                <span>{isArabic ? 'إنشاء مساحة عمل جديدة' : 'Create New Workspace'}</span>
              </h3>
              <p className="text-xs text-ink-secondary mt-0.5">
                {isArabic
                  ? 'أنشئ مساحة عمل مستقلة لشركة أو فرع جديد وقم بالتبديل إليها مباشرة.'
                  : 'Provision an isolated tenant workspace for a new company or personal sandbox.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label={isArabic ? 'نوع مساحة العمل' : 'Workspace Type'} htmlFor={newWsTypeId}>
                <select
                  id={newWsTypeId}
                  value={newWsType}
                  onChange={(e) => setNewWsType(e.target.value as 'BUSINESS' | 'PERSONAL')}
                  className={cn(selectClassName, 'w-full')}
                >
                  <option value="BUSINESS">
                    {isArabic ? 'أعمال / شركة (Business)' : 'Business / Company'}
                  </option>
                  <option value="PERSONAL">
                    {isArabic ? 'شخصي (Personal)' : 'Personal Workspace'}
                  </option>
                </select>
              </FormField>

              <FormField label={isArabic ? 'اسم مساحة العمل' : 'Workspace Name'} htmlFor={newWsNameId}>
                <input
                  id={newWsNameId}
                  type="text"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder={isArabic ? 'مثال: شركة أكمي' : 'e.g. Acme Gulf Corp'}
                  className={inputClassName}
                />
              </FormField>
            </div>

            {newWsType === 'BUSINESS' && (
              <FormField label={isArabic ? 'خطة الاشتراك' : 'Subscription Plan'} htmlFor={newWsPlanId}>
                <select
                  id={newWsPlanId}
                  value={newWsPlan}
                  onChange={(e) =>
                    setNewWsPlan(e.target.value as AdminWorkspaceSummary['planCode'])
                  }
                  className={cn(selectClassName, 'w-full')}
                >
                  <option value="BUSINESS_STARTER">Business Starter</option>
                  <option value="BUSINESS_GROWTH">Business Growth</option>
                  <option value="ENTERPRISE">Enterprise</option>
                </select>
              </FormField>
            )}

            <Button type="submit" variant="navy" size="md" disabled={busy}>
              {isArabic ? 'إنشاء والتبديل' : 'Create & Switch Workspace'}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
};
