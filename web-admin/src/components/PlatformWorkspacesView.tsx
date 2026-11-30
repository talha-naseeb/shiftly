import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { AdminWorkspaceSummary, UserSession } from '../api/adminSession';
import { ApiError } from '../api/client';
import {
  createPlatformWorkspace,
  fetchPlatformWorkspaces,
  PlatformWorkspaceRecord,
  PlatformWorkspaceStatus,
  updatePlatformWorkspace,
} from '../api/workspacesApi';
import { TemporaryPasswordModal } from './TemporaryPasswordModal';
import { Badge, BadgeTone } from './ui/Badge';
import { Button } from './ui/Button';
import { Card, CardContent } from './ui/Card';
import { inputClassName, selectClassName } from './ui/FormControls';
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
  const [createdPassword, setCreatedPassword] = useState<{
    password: string;
    ownerName: string;
  } | null>(null);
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
      setCreateForm({
        name: '',
        nameAr: '',
        ownerEmail: '',
        ownerName: '',
        planCode: 'BUSINESS_STARTER',
        seatsPurchased: '',
      });
      await loadTenants();
      if (result.accountCreated && result.temporaryPassword) {
        setCreatedPassword({
          password: result.temporaryPassword,
          ownerName: result.owner.fullName,
        });
      }
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to create tenant.',
      });
    } finally {
      setCreating(false);
    }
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="text"
              aria-label={isArabic ? 'اسم الشركة' : 'Business name'}
              value={createForm.name}
              onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
              placeholder={isArabic ? 'اسم الشركة *' : 'Business name *'}
              className={inputClassName}
            />
            <input
              type="text"
              aria-label={isArabic ? 'اسم الشركة بالعربية' : 'Business name (Arabic)'}
              value={createForm.nameAr}
              onChange={(e) => setCreateForm((f) => ({ ...f, nameAr: e.target.value }))}
              placeholder={isArabic ? 'اسم الشركة بالعربية' : 'Business name (Arabic)'}
              className={inputClassName}
            />
            <input
              type="email"
              aria-label={isArabic ? 'بريد مسؤول العميل' : 'Client admin email'}
              value={createForm.ownerEmail}
              onChange={(e) => setCreateForm((f) => ({ ...f, ownerEmail: e.target.value }))}
              placeholder={isArabic ? 'بريد مسؤول العميل *' : 'Client admin email *'}
              className={inputClassName}
            />
            <input
              type="text"
              aria-label={isArabic ? 'اسم مسؤول العميل' : 'Client admin name'}
              value={createForm.ownerName}
              onChange={(e) => setCreateForm((f) => ({ ...f, ownerName: e.target.value }))}
              placeholder={isArabic ? 'اسم مسؤول العميل' : 'Client admin name'}
              className={inputClassName}
            />
            <select
              aria-label={isArabic ? 'الخطة' : 'Plan'}
              value={createForm.planCode}
              onChange={(e) =>
                setCreateForm((f) => ({
                  ...f,
                  planCode: e.target.value as AdminWorkspaceSummary['planCode'],
                }))
              }
              className={selectClassName}
            >
              {BUSINESS_PLANS.map((p) => (
                <option key={p} value={p}>
                  {PLAN_LABELS[p] || p}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              aria-label={isArabic ? 'المقاعد المشتراة' : 'Seats purchased'}
              value={createForm.seatsPurchased}
              onChange={(e) => setCreateForm((f) => ({ ...f, seatsPurchased: e.target.value }))}
              placeholder={isArabic ? 'المقاعد (اختياري)' : 'Seats (optional)'}
              className={inputClassName}
            />
          </div>
          <div className="flex justify-end">
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleCreate()}
              disabled={creating}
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
          </div>
        </CardContent>
      </Card>

      {createdPassword && (
        <TemporaryPasswordModal
          password={createdPassword.password}
          employeeName={createdPassword.ownerName}
          isArabic={isArabic}
          onClose={() => setCreatedPassword(null)}
        />
      )}

      <Card>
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
