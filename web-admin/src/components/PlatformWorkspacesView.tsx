import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Building2, Check, Copy, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { AdminWorkspaceSummary, UserSession } from '../api/adminSession';
import { ApiError } from '../api/client';
import {
  createPlatformWorkspace,
  fetchPlatformWorkspaces,
  PlatformCreateWorkspaceResult,
  PlatformWorkspaceRecord,
  PlatformWorkspaceStatus,
  updatePlatformWorkspace,
} from '../api/workspacesApi';
import { Badge, BadgeTone } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardContent } from './ui/Card';
import { FormField, inputClassName, selectClassName } from './ui/FormControls';
import { PageHeader } from './ui/PageHeader';
import { EmptyState, StateNotice } from './ui/StateNotice';
import { cn } from './ui/cn';
import { useToast } from './ui/ToastProvider';
import { PLAN_LABELS, PLANS } from './workspaces/planLabels';

interface PlatformWorkspacesViewProps {
  isArabic: boolean;
  session: UserSession;
}

const STATUSES: PlatformWorkspaceStatus[] = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'];

const BUSINESS_PLANS = PLANS.filter((p) => p.startsWith('BUSINESS') || p === 'ENTERPRISE');
const WIZARD_STEPS = [
  { en: 'Business', ar: 'الشركة' },
  { en: 'Owner account', ar: 'حساب المالك' },
  { en: 'Plan & seats', ar: 'الخطة والمقاعد' },
  { en: 'Review', ar: 'المراجعة' },
] as const;

/** Plan facts mirror the backend entitlements (getEntitlementsForPlan). */
const PLAN_META: Record<
  string,
  { defaultSeats: number; featuresEn: string[]; featuresAr: string[] }
> = {
  BUSINESS_STARTER: {
    defaultSeats: 10,
    featuresEn: ['Team approvals'],
    featuresAr: ['اعتمادات الفريق'],
  },
  BUSINESS_GROWTH: {
    defaultSeats: 50,
    featuresEn: ['Payroll & WPS', 'SSO sign-in', 'Audit log', 'API access'],
    featuresAr: ['الرواتب وWPS', 'الدخول الموحد SSO', 'سجل التدقيق', 'وصول API'],
  },
  ENTERPRISE: {
    defaultSeats: 10000,
    featuresEn: ['Everything in Growth', 'Directory sync', 'Custom branding'],
    featuresAr: ['كل مزايا النمو', 'مزامنة الدليل', 'هوية بصرية مخصصة'],
  },
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tenantStatusTone(status: PlatformWorkspaceStatus): BadgeTone {
  if (status === 'ACTIVE') return 'success';
  if (status === 'SUSPENDED') return 'danger';
  return 'neutral';
}

/**
 * Shiftly operator control plane for managing client tenants, plans, seat limits, and status.
 */
export const PlatformWorkspacesView: React.FC<PlatformWorkspacesViewProps> = ({
  isArabic,
  session,
}) => {
  const [tenants, setTenants] = useState<PlatformWorkspaceRecord[]>([]);
  const [drafts, setDrafts] = useState<
    Record<string, { planCode: AdminWorkspaceSummary['planCode']; seatsPurchased: string }>
  >({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PlatformWorkspaceStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ text: string } | null>(null);
  const [createForm, setCreateForm] = useState({
    name: '',
    nameAr: '',
    ownerEmail: '',
    ownerName: '',
    planCode: 'BUSINESS_STARTER' as AdminWorkspaceSummary['planCode'],
    seatsPurchased: '',
  });
  const [creating, setCreating] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [createdResult, setCreatedResult] = useState<PlatformCreateWorkspaceResult | null>(null);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [passwordCopyError, setPasswordCopyError] = useState(false);
  const nameFieldId = useId();
  const nameArFieldId = useId();
  const ownerEmailFieldId = useId();
  const ownerNameFieldId = useId();
  const seatsFieldId = useId();
  const toast = useToast();
  // Action outcomes float as toasts; only the loader failure stays inline in the
  // section it affects.
  const notifyAction = useCallback(
    (next: { type: 'ok' | 'err'; text: string } | null) => {
      if (next) toast.notify(next.text, next.type === 'ok' ? 'success' : 'error');
    },
    [toast],
  );
  const tenantsSeqRef = useRef(0);

  const loadTenants = useCallback(async () => {
    const seq = ++tenantsSeqRef.current;
    if (!session.user.isPlatformAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchPlatformWorkspaces(search, statusFilter);
      if (tenantsSeqRef.current !== seq) return;
      setTenants(list);
      const nextDrafts: Record<
        string,
        { planCode: AdminWorkspaceSummary['planCode']; seatsPurchased: string }
      > = {};
      for (const t of list) {
        nextDrafts[t.id] = {
          planCode: t.planCode,
          seatsPurchased: String(t.seats.seatsPurchased),
        };
      }
      setDrafts(nextDrafts);
    } catch (error) {
      if (tenantsSeqRef.current !== seq) return;
      setLoadError({
        text: error instanceof ApiError ? error.message : 'Unable to load platform tenants.',
      });
    } finally {
      if (tenantsSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [search, statusFilter, session.user.isPlatformAdmin]);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  if (!session.user.isPlatformAdmin) {
    return (
      <StateNotice tone="error">
        {isArabic
          ? 'صلاحيات مشغل المنصة مطلوبة للوصول إلى هذه الصفحة.'
          : 'Platform operator privileges are required to access tenant management.'}
      </StateNotice>
    );
  }

  const handleSave = async (tenant: PlatformWorkspaceRecord) => {
    const draft = drafts[tenant.id];
    if (!draft) return;
    setBusyId(tenant.id);
    try {
      const parsedSeats = Number(draft.seatsPurchased);
      await updatePlatformWorkspace(tenant.id, {
        planCode: draft.planCode,
        ...(Number.isFinite(parsedSeats) && parsedSeats > 0 ? { seatsPurchased: parsedSeats } : {}),
      });
      notifyAction({
        type: 'ok',
        text: isArabic ? `تم تحديث ${tenant.name}.` : `Updated plan & seats for ${tenant.name}.`,
      });
      await loadTenants();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to update tenant.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (tenant: PlatformWorkspaceRecord) => {
    const nextStatus: PlatformWorkspaceStatus =
      tenant.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusyId(tenant.id);
    try {
      await updatePlatformWorkspace(tenant.id, { status: nextStatus });
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم تغيير حالة ${tenant.name} إلى ${nextStatus}.`
          : `${tenant.name} is now ${nextStatus}.`,
      });
      await loadTenants();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to change workspace status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async () => {
    if (!createForm.name.trim() || !createForm.ownerEmail.trim()) {
      notifyAction({
        type: 'err',
        text: isArabic
          ? 'اسم الشركة وبريد مسؤول العميل مطلوبان.'
          : 'Business name and client admin email are required.',
      });
      return;
    }
    setCreating(true);
    try {
      const parsedSeats = Number(createForm.seatsPurchased);
      const result = await createPlatformWorkspace({
        name: createForm.name.trim(),
        ...(createForm.nameAr.trim() ? { nameAr: createForm.nameAr.trim() } : {}),
        ownerEmail: createForm.ownerEmail.trim(),
        ...(createForm.ownerName.trim() ? { ownerName: createForm.ownerName.trim() } : {}),
        planCode: createForm.planCode,
        ...(Number.isFinite(parsedSeats) && parsedSeats > 0
          ? { seatsPurchased: parsedSeats }
          : {}),
      });
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم إنشاء ${result.workspace.name} وتعيين ${result.owner.email} مالكاً.`
          : `Created ${result.workspace.name} — ${result.owner.email} is the owner.`,
      });
      setCreatedResult(result);
      setPasswordCopied(false);
      setPasswordCopyError(false);
      setWizardStep(WIZARD_STEPS.length);
      await loadTenants();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to create tenant.',
      });
    } finally {
      setCreating(false);
    }
  };

  // Wizard step gating — presentation only; mirrors the API rules
  // (name/ownerName min length 2, ownerEmail a real email and never the
  // operator's own address, seats an integer in 1..100000 when provided).
  const trimmedName = createForm.name.trim();
  const trimmedOwnerEmail = createForm.ownerEmail.trim();
  const trimmedOwnerName = createForm.ownerName.trim();
  const trimmedSeats = createForm.seatsPurchased.trim();
  const businessStepValid = trimmedName.length >= 2;
  const ownerEmailFormatValid = EMAIL_PATTERN.test(trimmedOwnerEmail);
  const ownerIsOperator =
    trimmedOwnerEmail.length > 0 &&
    trimmedOwnerEmail.toLowerCase() === session.user.email.trim().toLowerCase();
  const ownerNameValid = trimmedOwnerName.length === 0 || trimmedOwnerName.length >= 2;
  const ownerStepValid = ownerEmailFormatValid && !ownerIsOperator && ownerNameValid;
  const seatsNumber = Number(trimmedSeats);
  const seatsStepValid =
    trimmedSeats.length === 0 ||
    (Number.isInteger(seatsNumber) && seatsNumber >= 1 && seatsNumber <= 100000);
  const stepValidity = [businessStepValid, ownerStepValid, seatsStepValid, true];
  const selectedPlanMeta = PLAN_META[createForm.planCode] ?? PLAN_META.BUSINESS_STARTER;

  const resetWizard = () => {
    setCreateForm({
      name: '',
      nameAr: '',
      ownerEmail: '',
      ownerName: '',
      planCode: 'BUSINESS_STARTER',
      seatsPurchased: '',
    });
    setCreatedResult(null);
    setPasswordCopied(false);
    setPasswordCopyError(false);
    setWizardStep(0);
  };

  const handleCopyPassword = async () => {
    if (!createdResult?.temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(createdResult.temporaryPassword);
      setPasswordCopied(true);
      setPasswordCopyError(false);
    } catch {
      setPasswordCopied(false);
      setPasswordCopyError(true);
    }
  };

  const scrollToTenants = () => {
    document
      .getElementById('platform-tenants-list')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeCount = tenants.filter((t) => t.status === 'ACTIVE').length;
  const inactiveCount = tenants.filter((t) => t.status !== 'ACTIVE').length;
  const totalUsedSeats = tenants.reduce((sum, t) => sum + t.seats.usedSeats, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title={isArabic ? 'إدارة المنصة والعملاء' : 'Platform Tenants & Subscriptions'}
        subtitle={
          isArabic
            ? 'التحكم الحصري لمالك منصة Shiftly في خطط الشركات، المقاعد، وحالة المستأجرين.'
            : 'Shiftly platform owner control over client workspaces, subscription plans, seat allocation, and tenant status.'
        }
        badge={
          <Badge tone="brand">
            <ShieldCheck size={12} aria-hidden="true" />
            <span>{isArabic ? 'لوحة مشغل Shiftly' : 'Shiftly Operator Control Plane'}</span>
          </Badge>
        }
        actions={
          <Button variant="outline" size="sm" onClick={() => void loadTenants()} disabled={loading}>
            <RefreshCw
              size={14}
              className={loading ? 'motion-safe:animate-spin' : ''}
              aria-hidden="true"
            />
            <span>{isArabic ? 'تحديث' : 'Refresh'}</span>
          </Button>
        }
      />

      {loadError && <StateNotice tone="error">{loadError.text}</StateNotice>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm">
          <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">
            {isArabic ? 'إجمالي مساحات العمل' : 'Total Tenants'}
          </p>
          <p className="mt-1 text-2xl font-bold text-ink-primary tabular-nums">{tenants.length}</p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">
            {isArabic ? 'نشط' : 'Active'}
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {activeCount}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">
            {isArabic ? 'موقوف / مؤرشف' : 'Suspended / Archived'}
          </p>
          <p className="mt-1 text-2xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
            {inactiveCount}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">
            {isArabic ? 'المقاعد المستخدمة' : 'Seats In Use'}
          </p>
          <p className="mt-1 text-2xl font-bold text-ink-primary tabular-nums">
            {totalUsedSeats}
          </p>
        </Card>
      </div>

      <Card>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2">
            <Building2 size={16} className="text-brand-600 dark:text-brand-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-ink-primary">
              {isArabic ? 'إضافة شركة جديدة' : 'Onboard a New Business'}
            </h3>
          </div>
          <p className="text-xs text-ink-muted">
            {isArabic
              ? 'ينشئ مساحة العمل وحساب مسؤول العميل فقط — لا تتم إضافتك عضواً في مساحة العميل ولا ترى بيانات موظفيه.'
              : 'Creates the workspace and the client admin account only — you are not added as a member and never see the client’s employee data.'}
          </p>
          {wizardStep < WIZARD_STEPS.length ? (
            <>
              <ol
                className="flex flex-wrap items-center gap-x-2 gap-y-2"
                aria-label={isArabic ? 'خطوات إضافة شركة' : 'Onboarding steps'}
              >
                {WIZARD_STEPS.map((step, idx) => {
                  const state =
                    idx < wizardStep ? 'done' : idx === wizardStep ? 'current' : 'upcoming';
                  return (
                    <li key={step.en} className="flex items-center gap-2">
                      <span
                        className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                          state === 'done' && 'bg-emerald-600 text-white dark:bg-emerald-500',
                          state === 'current' && 'bg-brand-600 text-white dark:bg-brand-500',
                          state === 'upcoming' &&
                            'border border-line bg-surface-subtle text-ink-muted',
                        )}
                        aria-hidden="true"
                      >
                        {state === 'done' ? <Check size={12} /> : idx + 1}
                      </span>
                      <span
                        className={cn(
                          'text-[11px] font-semibold whitespace-nowrap',
                          state === 'upcoming' ? 'text-ink-muted' : 'text-ink-primary',
                          idx !== wizardStep && 'hidden sm:inline',
                        )}
                      >
                        {isArabic ? step.ar : step.en}
                      </span>
                      {idx < WIZARD_STEPS.length - 1 && (
                        <span className="mx-1 h-px w-4 sm:w-8 bg-line" aria-hidden="true" />
                      )}
                    </li>
                  );
                })}
              </ol>

              {wizardStep === 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={isArabic ? 'اسم الشركة' : 'Business name'}
                      htmlFor={nameFieldId}
                      required
                      error={
                        trimmedName.length === 1
                          ? isArabic
                            ? 'يجب أن يكون اسم الشركة حرفين على الأقل.'
                            : 'Business name must be at least 2 characters.'
                          : null
                      }
                    >
                      <input
                        id={nameFieldId}
                        type="text"
                        value={createForm.name}
                        onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder={isArabic ? 'مثال: شركة أكمي للتجارة' : 'e.g. Acme Trading Co.'}
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField
                      label={isArabic ? 'اسم الشركة بالعربية' : 'Business name (Arabic)'}
                      htmlFor={nameArFieldId}
                      hint={
                        isArabic
                          ? 'اختياري — يظهر في الواجهة العربية.'
                          : 'Optional — shown in the Arabic interface.'
                      }
                    >
                      <input
                        id={nameArFieldId}
                        type="text"
                        value={createForm.nameAr}
                        onChange={(e) => setCreateForm((f) => ({ ...f, nameAr: e.target.value }))}
                        placeholder={isArabic ? 'اسم الشركة بالعربية' : 'Business name (Arabic)'}
                        className={inputClassName}
                      />
                    </FormField>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {isArabic
                      ? 'تُنشأ مساحة العمل بإعدادات سعودية افتراضية (آسيا/الرياض، ريال سعودي) — ويمكن لمسؤول العميل تغيير الدولة والمنطقة الزمنية والعملة لاحقاً من إعدادات مساحة العمل.'
                      : 'The workspace starts with Saudi defaults (Asia/Riyadh, SAR) — the client admin can change country, timezone, and currency later in Workspace Settings.'}
                  </p>
                </div>
              )}

              {wizardStep === 1 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={isArabic ? 'بريد مسؤول العميل' : 'Client admin email'}
                      htmlFor={ownerEmailFieldId}
                      required
                      error={
                        trimmedOwnerEmail.length > 0 && !ownerEmailFormatValid
                          ? isArabic
                            ? 'أدخل بريداً إلكترونياً صحيحاً.'
                            : 'Enter a valid email address.'
                          : ownerIsOperator
                            ? isArabic
                              ? 'هذا بريدك كمُشغّل للمنصة — يجب أن ينتمي بريد مسؤول العميل إلى العميل.'
                              : 'This is your own operator email — the client admin email must belong to the client.'
                            : null
                      }
                      hint={
                        isArabic
                          ? 'يسجل مسؤول العميل الدخول بهذا البريد.'
                          : 'The client admin signs in with this email.'
                      }
                    >
                      <input
                        id={ownerEmailFieldId}
                        type="email"
                        value={createForm.ownerEmail}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, ownerEmail: e.target.value }))
                        }
                        placeholder="owner@client-company.com"
                        className={inputClassName}
                      />
                    </FormField>
                    <FormField
                      label={isArabic ? 'اسم مسؤول العميل' : 'Client admin name'}
                      htmlFor={ownerNameFieldId}
                      error={
                        !ownerNameValid
                          ? isArabic
                            ? 'يجب أن يكون الاسم حرفين على الأقل عند إدخاله.'
                            : 'Name must be at least 2 characters when provided.'
                          : null
                      }
                      hint={
                        isArabic
                          ? 'اختياري — اسم العرض لحساب المسؤول.'
                          : 'Optional — display name for the admin account.'
                      }
                    >
                      <input
                        id={ownerNameFieldId}
                        type="text"
                        value={createForm.ownerName}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, ownerName: e.target.value }))
                        }
                        placeholder={isArabic ? 'مثال: سارة العتيبي' : 'e.g. Sara Alotaibi'}
                        className={inputClassName}
                      />
                    </FormField>
                  </div>
                  <StateNotice tone="info">
                    {isArabic
                      ? 'يصبح هذا الشخص مالك مساحة العمل — مسؤول العميل الذي يدير الشركة في Shiftly. لا تتم إضافتك عضواً في مساحة العميل ولا ترى بيانات موظفيه.'
                      : 'This person becomes the workspace Owner — the client admin who runs the business in Shiftly. You are not added as a member of their workspace and never see their employee data.'}
                  </StateNotice>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-3">
                  <div
                    className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                    role="radiogroup"
                    aria-label={isArabic ? 'الخطة' : 'Plan'}
                  >
                    {BUSINESS_PLANS.map((plan) => {
                      const meta = PLAN_META[plan] ?? PLAN_META.BUSINESS_STARTER;
                      const selected = createForm.planCode === plan;
                      return (
                        <button
                          key={plan}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setCreateForm((f) => ({ ...f, planCode: plan }))}
                          className={cn(
                            'rounded-xl border p-3.5 text-start transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
                            selected
                              ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600/40 dark:bg-brand-500/10'
                              : 'border-line bg-surface-card hover:bg-surface-subtle',
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-ink-primary">
                              {PLAN_LABELS[plan] || plan}
                            </span>
                            {selected && (
                              <Check
                                size={14}
                                className="text-brand-600 dark:text-brand-400"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="mt-1 block text-[11px] text-ink-muted">
                            {isArabic
                              ? 'يشمل ' +
                                meta.defaultSeats.toLocaleString('ar-EG') +
                                ' مقعداً افتراضياً'
                              : 'Includes ' +
                                meta.defaultSeats.toLocaleString() +
                                ' seats by default'}
                          </span>
                          <span className="mt-2 block space-y-0.5">
                            {(isArabic ? meta.featuresAr : meta.featuresEn).map((feature) => (
                              <span key={feature} className="block text-[11px] text-ink-secondary">
                                • {feature}
                              </span>
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <FormField
                    label={isArabic ? 'المقاعد المشتراة' : 'Seats purchased'}
                    htmlFor={seatsFieldId}
                    error={
                      !seatsStepValid
                        ? isArabic
                          ? 'أدخل عدداً صحيحاً بين 1 و100000 أو اترك الحقل فارغاً.'
                          : 'Enter a whole number between 1 and 100,000, or leave it empty.'
                        : null
                    }
                    hint={
                      isArabic
                        ? 'اختياري — اتركه فارغاً لاستخدام افتراضي الخطة. أي رقم هنا يتجاوز حد المقاعد.'
                        : 'Optional — leave empty to use the plan default. A number here overrides the seat cap.'
                    }
                  >
                    <input
                      id={seatsFieldId}
                      type="number"
                      min={1}
                      max={100000}
                      value={createForm.seatsPurchased}
                      onChange={(e) =>
                        setCreateForm((f) => ({ ...f, seatsPurchased: e.target.value }))
                      }
                      placeholder={isArabic ? 'افتراضي الخطة' : 'Plan default'}
                      className={cn(inputClassName, 'sm:max-w-xs')}
                    />
                  </FormField>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="space-y-3">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-line bg-surface-subtle/60 p-4">
                    <div>
                      <dt className="text-[11px] font-semibold text-ink-muted">
                        {isArabic ? 'اسم الشركة' : 'Business name'}
                      </dt>
                      <dd className="text-xs font-semibold text-ink-primary">{trimmedName}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold text-ink-muted">
                        {isArabic ? 'اسم الشركة بالعربية' : 'Business name (Arabic)'}
                      </dt>
                      <dd className="text-xs font-semibold text-ink-primary">
                        {createForm.nameAr.trim() || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold text-ink-muted">
                        {isArabic ? 'مسؤول العميل (المالك)' : 'Client admin (Owner)'}
                      </dt>
                      <dd className="text-xs font-semibold text-ink-primary">
                        {trimmedOwnerName ? trimmedOwnerName + ' · ' : ''}
                        {trimmedOwnerEmail}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold text-ink-muted">
                        {isArabic ? 'الخطة والمقاعد' : 'Plan & seats'}
                      </dt>
                      <dd className="text-xs font-semibold text-ink-primary">
                        {PLAN_LABELS[createForm.planCode] || createForm.planCode}
                        {' · '}
                        {trimmedSeats
                          ? isArabic
                            ? trimmedSeats + ' مقعداً'
                            : trimmedSeats + ' seats'
                          : isArabic
                            ? 'افتراضي الخطة (' +
                              selectedPlanMeta.defaultSeats.toLocaleString('ar-EG') +
                              ')'
                            : 'Plan default (' +
                              selectedPlanMeta.defaultSeats.toLocaleString() +
                              ')'}
                      </dd>
                    </div>
                  </dl>
                  <StateNotice tone="info">
                    {isArabic
                      ? 'عند الإنشاء تصبح مساحة العمل نشطة فوراً. إذا كان البريد جديداً، تُنشأ كلمة مرور مؤقتة لمرة واحدة وتظهر لك في الخطوة التالية — ويُلزم المسؤول بتغييرها عند أول تسجيل دخول.'
                      : 'On create, the workspace goes live immediately (status ACTIVE). If the email is new, a one-time temporary password is generated and shown to you on the next step — the owner must change it at first sign-in.'}
                  </StateNotice>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
                  disabled={wizardStep === 0 || creating}
                >
                  <span>{isArabic ? 'رجوع' : 'Back'}</span>
                </Button>
                {wizardStep < WIZARD_STEPS.length - 1 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      setWizardStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1))
                    }
                    disabled={!stepValidity[wizardStep]}
                  >
                    <span>{isArabic ? 'متابعة' : 'Continue'}</span>
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleCreate()}
                    disabled={creating || !businessStepValid || !ownerStepValid || !seatsStepValid}
                  >
                    <span>
                      {creating
                        ? isArabic
                          ? 'جاري الإنشاء...'
                          : 'Creating...'
                        : isArabic
                          ? 'إنشاء الشركة'
                          : 'Create Business'}
                    </span>
                  </Button>
                )}
              </div>
            </>
          ) : createdResult ? (
            <div className="space-y-4">
              <StateNotice
                tone="success"
                title={
                  isArabic
                    ? createdResult.workspace.name + ' أصبحت نشطة الآن'
                    : createdResult.workspace.name + ' is live'
                }
              >
                {isArabic
                  ? 'مساحة العمل نشطة على خطة ' +
                    (PLAN_LABELS[createForm.planCode] || createForm.planCode) +
                    '، و' +
                    createdResult.owner.email +
                    ' هو المالك.'
                  : 'The workspace is ACTIVE on the ' +
                    (PLAN_LABELS[createForm.planCode] || createForm.planCode) +
                    ' plan, and ' +
                    createdResult.owner.email +
                    ' is the Owner.'}
              </StateNotice>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-line bg-surface-subtle/60 p-4">
                <div>
                  <dt className="text-[11px] font-semibold text-ink-muted">
                    {isArabic ? 'مساحة العمل' : 'Workspace'}
                  </dt>
                  <dd className="text-xs font-semibold text-ink-primary">
                    {createdResult.workspace.name}
                    {' · '}
                    {createdResult.workspace.slug}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold text-ink-muted">
                    {isArabic ? 'المالك' : 'Owner'}
                  </dt>
                  <dd className="text-xs font-semibold text-ink-primary">
                    {createdResult.owner.fullName}
                    {' · '}
                    {createdResult.owner.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold text-ink-muted">
                    {isArabic ? 'الخطة والمقاعد' : 'Plan & seats'}
                  </dt>
                  <dd className="text-xs font-semibold text-ink-primary">
                    {PLAN_LABELS[createForm.planCode] || createForm.planCode}
                    {' · '}
                    {trimmedSeats
                      ? isArabic
                        ? trimmedSeats + ' مقعداً'
                        : trimmedSeats + ' seats'
                      : isArabic
                        ? 'افتراضي الخطة (' +
                          selectedPlanMeta.defaultSeats.toLocaleString('ar-EG') +
                          ')'
                        : 'Plan default (' + selectedPlanMeta.defaultSeats.toLocaleString() + ')'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold text-ink-muted">
                    {isArabic ? 'الحالة' : 'Status'}
                  </dt>
                  <dd className="text-xs font-semibold text-ink-primary">
                    <Badge tone="success">ACTIVE</Badge>
                  </dd>
                </div>
              </dl>

              {createdResult.accountCreated && createdResult.temporaryPassword ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-ink-primary">
                    {isArabic
                      ? 'كلمة المرور المؤقتة لمسؤول العميل'
                      : "Client admin's temporary password"}
                  </p>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-subtle px-3.5 py-3">
                    <code className="flex-1 select-all break-all font-mono text-sm font-bold tracking-wide text-ink-primary tabular-nums">
                      {createdResult.temporaryPassword}
                    </code>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => void handleCopyPassword()}
                      aria-label={isArabic ? 'نسخ كلمة المرور' : 'Copy password'}
                    >
                      {passwordCopied ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                      <span>
                        {passwordCopied
                          ? isArabic
                            ? 'تم النسخ'
                            : 'Copied'
                          : isArabic
                            ? 'نسخ'
                            : 'Copy'}
                      </span>
                    </Button>
                  </div>
                  {passwordCopyError && (
                    <StateNotice tone="error">
                      {isArabic
                        ? 'تعذر النسخ التلقائي — انسخ كلمة المرور يدوياً.'
                        : 'Automatic copy failed — copy the password manually.'}
                    </StateNotice>
                  )}
                  <StateNotice tone="warning">
                    {isArabic
                      ? 'تظهر كلمة المرور مرة واحدة فقط هنا. تُرسل أيضاً رسالة ترحيب بالبريد إلى مسؤول العميل — شارك كلمة المرور معه بشكل آمن إذا لزم الأمر.'
                      : 'This password is shown once, here. A welcome email is also queued to the client admin — share the password with them securely if needed.'}
                  </StateNotice>
                  <ol className="list-decimal space-y-1 ps-5 text-xs leading-relaxed text-ink-secondary">
                    <li>
                      {isArabic
                        ? 'شارك كلمة المرور المؤقتة مع مسؤول العميل بشكل آمن — تظهر مرة واحدة فقط.'
                        : 'Share the temporary password with the client admin securely — it is shown only once.'}
                    </li>
                    <li>
                      {isArabic
                        ? 'يسجل المسؤول الدخول إلى Shiftly ببريده وكلمة المرور المؤقتة.'
                        : 'They sign in to Shiftly with their email and the temporary password.'}
                    </li>
                    <li>
                      {isArabic
                        ? 'يُلزم بتعيين كلمة مرور جديدة عند أول تسجيل دخول، ثم يصل إلى مساحة عمله كمالك ويمكنه دعوة فريقه وإضافة الموظفين.'
                        : 'They must set a new password at first sign-in, then land in their workspace as Owner and can invite their team and add employees.'}
                    </li>
                  </ol>
                </div>
              ) : (
                <StateNotice tone="info">
                  {isArabic
                    ? 'كان لدى ' +
                      createdResult.owner.email +
                      ' حساب Shiftly مسبقاً، لذا لم تُنشأ كلمة مرور جديدة. أصبح الحساب مالكاً لمساحة العمل هذه ويسجل الدخول بكلمة مروره الحالية.'
                    : createdResult.owner.email +
                      ' already had a Shiftly account, so no new password was created. The account is now Owner of this workspace and signs in with its existing password.'}
                </StateNotice>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={scrollToTenants}>
                  <span>{isArabic ? 'عرض قائمة العملاء' : 'View tenants list'}</span>
                </Button>
                <Button variant="primary" size="sm" onClick={resetWizard}>
                  <span>{isArabic ? 'إضافة شركة أخرى' : 'Onboard another business'}</span>
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card id="platform-tenants-list">
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                size={14}
                className="absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label={isArabic ? 'البحث عن مساحة عمل' : 'Search workspaces'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isArabic ? 'ابحث باسم الشركة أو المعرف...' : 'Search by company name or slug...'
                }
                className={cn(inputClassName, 'ps-9 pe-3')}
              />
            </div>
            <select
              aria-label={isArabic ? 'تصفية حسب الحالة' : 'Filter by status'}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as PlatformWorkspaceStatus | '')}
              className={cn(selectClassName, 'w-full sm:w-44')}
            >
              <option value="">{isArabic ? 'كل الحالات' : 'All Statuses'}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <p className="text-xs text-ink-muted py-8 text-center font-semibold">
              {isArabic ? 'جاري تحميل العملاء...' : 'Loading tenants...'}
            </p>
          ) : tenants.length === 0 ? (
            <EmptyState
              icon={<Building2 size={20} />}
              title={isArabic ? 'لا توجد مساحات عمل مطابقة.' : 'No matching workspaces found.'}
            />
          ) : (
            <>
              {/* Mobile Tenant Cards (< md) */}
              <div className="md:hidden space-y-3">
                {tenants.map((tenant) => {
                  const draft = drafts[tenant.id] ?? {
                    planCode: tenant.planCode,
                    seatsPurchased: String(tenant.seats.seatsPurchased),
                  };
                  const isCurrentSessionWs = session.workspace?.id === tenant.id;
                  return (
                    <div
                      key={`mobile-tenant-${tenant.id}`}
                      className="rounded-xl border border-line bg-surface-subtle/60 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-xs font-bold text-ink-primary">{tenant.name}</p>
                            {isCurrentSessionWs && (
                              <Badge tone="brand">{isArabic ? 'الحالي' : 'CURRENT'}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-ink-muted">
                            {tenant.slug} · {tenant.type}
                          </p>
                        </div>
                        <Badge tone={tenantStatusTone(tenant.status)}>{tenant.status}</Badge>
                      </div>

                      <div className="text-xs text-ink-secondary">
                        <span className="font-semibold text-ink-primary">
                          {tenant.owner?.fullName ?? '—'}
                        </span>{' '}
                        · {tenant.owner?.email ?? '—'}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                            {isArabic ? 'الخطة' : 'Plan'}
                          </label>
                          <select
                            aria-label={
                              isArabic ? `خطة ${tenant.name}` : `Plan for ${tenant.name}`
                            }
                            value={draft.planCode}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [tenant.id]: {
                                  ...draft,
                                  planCode: e.target.value as AdminWorkspaceSummary['planCode'],
                                },
                              }))
                            }
                            className={cn(selectClassName, 'w-full')}
                          >
                            {PLANS.map((p) => (
                              <option key={p} value={p}>
                                {PLAN_LABELS[p] || p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                            {isArabic ? 'المقاعد' : 'Seats'} ({tenant.seats.usedSeats}/)
                          </label>
                          <input
                            type="number"
                            aria-label={
                              isArabic ? `مقاعد ${tenant.name}` : `Seats for ${tenant.name}`
                            }
                            min={Math.max(1, tenant.seats.usedSeats)}
                            value={draft.seatsPurchased}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [tenant.id]: { ...draft, seatsPurchased: e.target.value },
                              }))
                            }
                            className={cn(inputClassName, 'tabular-nums')}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyId === tenant.id}
                          onClick={() => void handleSave(tenant)}
                        >
                          {isArabic ? 'حفظ' : 'Save'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === tenant.id || isCurrentSessionWs}
                          onClick={() => void handleToggleStatus(tenant)}
                          title={
                            isCurrentSessionWs
                              ? 'Switch workspaces before suspending your active workspace'
                              : undefined
                          }
                          className={
                            tenant.status === 'ACTIVE'
                              ? 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/10'
                              : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/10'
                          }
                        >
                          {tenant.status === 'ACTIVE'
                            ? isArabic
                              ? 'إيقاف'
                              : 'Suspend'
                            : isArabic
                              ? 'تفعيل'
                              : 'Activate'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-start border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-surface-subtle text-[11px] font-bold text-ink-muted uppercase tracking-wider">
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'مساحة العمل' : 'Workspace'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'المالك' : 'Owner'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الخطة' : 'Plan'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'المقاعد' : 'Seats'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                      <th className="py-2.5 px-3 text-end">{isArabic ? 'إجراء' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {tenants.map((tenant) => {
                      const draft = drafts[tenant.id] ?? {
                        planCode: tenant.planCode,
                        seatsPurchased: String(tenant.seats.seatsPurchased),
                      };
                      const isCurrentSessionWs = session.workspace?.id === tenant.id;
                      return (
                        <tr key={tenant.id} className="align-middle hover:bg-surface-subtle/50 transition-colors">
                          <td className="py-3 pe-3 ps-3">
                            <div className="font-semibold text-ink-primary flex items-center gap-1.5">
                              <span>{tenant.name}</span>
                              {isCurrentSessionWs && (
                                <Badge tone="brand">{isArabic ? 'الحالي' : 'CURRENT'}</Badge>
                              )}
                            </div>
                            <div className="text-xs text-ink-secondary">
                              {tenant.slug} · {tenant.type}
                            </div>
                          </td>
                          <td className="py-3 pe-3 ps-3">
                            <div className="font-semibold text-ink-primary">
                              {tenant.owner?.fullName ?? '—'}
                            </div>
                            <div className="text-xs text-ink-secondary">
                              {tenant.owner?.email ?? '—'}
                            </div>
                          </td>
                          <td className="py-3 pe-3 ps-3">
                            <select
                              aria-label={
                                isArabic ? `خطة ${tenant.name}` : `Plan for ${tenant.name}`
                              }
                              value={draft.planCode}
                              onChange={(e) =>
                                setDrafts((prev) => ({
                                  ...prev,
                                  [tenant.id]: {
                                    ...draft,
                                    planCode: e.target.value as AdminWorkspaceSummary['planCode'],
                                  },
                                }))
                              }
                              className={selectClassName}
                            >
                              {PLANS.map((p) => (
                                <option key={p} value={p}>
                                  {PLAN_LABELS[p] || p}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 pe-3 ps-3">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-ink-secondary whitespace-nowrap tabular-nums">
                                {tenant.seats.usedSeats} /
                              </span>
                              <input
                                type="number"
                                aria-label={
                                  isArabic ? `مقاعد ${tenant.name}` : `Seats for ${tenant.name}`
                                }
                                min={Math.max(1, tenant.seats.usedSeats)}
                                value={draft.seatsPurchased}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [tenant.id]: { ...draft, seatsPurchased: e.target.value },
                                  }))
                                }
                                className={cn(inputClassName, 'w-20 tabular-nums')}
                              />
                            </div>
                          </td>
                          <td className="py-3 pe-3 ps-3">
                            <Badge tone={tenantStatusTone(tenant.status)}>{tenant.status}</Badge>
                          </td>
                          <td className="py-3 px-3 text-end">
                            <div className="inline-flex items-center justify-end gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={busyId === tenant.id}
                                onClick={() => void handleSave(tenant)}
                              >
                                {isArabic ? 'حفظ' : 'Save'}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyId === tenant.id || isCurrentSessionWs}
                                onClick={() => void handleToggleStatus(tenant)}
                                title={
                                  isCurrentSessionWs
                                    ? 'Switch workspaces before suspending your active workspace'
                                    : undefined
                                }
                                className={
                                  tenant.status === 'ACTIVE'
                                    ? 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/10'
                                    : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/10'
                                }
                              >
                                {tenant.status === 'ACTIVE'
                                  ? isArabic
                                    ? 'إيقاف'
                                    : 'Suspend'
                                  : isArabic
                                    ? 'تفعيل'
                                    : 'Activate'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
