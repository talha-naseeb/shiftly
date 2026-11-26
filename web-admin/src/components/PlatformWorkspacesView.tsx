import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { AdminWorkspaceSummary, UserSession } from '../api/adminSession';
import { ApiError } from '../api/client';
import {
  fetchPlatformWorkspaces,
  PlatformWorkspaceRecord,
  PlatformWorkspaceStatus,
  updatePlatformWorkspace,
} from '../api/workspacesApi';

interface PlatformWorkspacesViewProps {
  isArabic: boolean;
  session: UserSession;
}

const PLANS: AdminWorkspaceSummary['planCode'][] = [
  'INDIVIDUAL_FREE',
  'INDIVIDUAL_PRO',
  'BUSINESS_STARTER',
  'BUSINESS_GROWTH',
  'ENTERPRISE',
];

const STATUSES: PlatformWorkspaceStatus[] = ['ACTIVE', 'SUSPENDED', 'ARCHIVED'];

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
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
      setBanner({
        type: 'err',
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
      <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 p-6 text-sm font-semibold text-rose-800 dark:text-rose-200">
        {isArabic
          ? 'صلاحيات مشغل المنصة مطلوبة للوصول إلى هذه الصفحة.'
          : 'Platform operator privileges are required to access tenant management.'}
      </div>
    );
  }

  const handleSave = async (tenant: PlatformWorkspaceRecord) => {
    const draft = drafts[tenant.id];
    if (!draft) return;
    setBusyId(tenant.id);
    setBanner(null);
    try {
      const parsedSeats = Number(draft.seatsPurchased);
      await updatePlatformWorkspace(tenant.id, {
        planCode: draft.planCode,
        ...(Number.isFinite(parsedSeats) && parsedSeats > 0 ? { seatsPurchased: parsedSeats } : {}),
      });
      setBanner({
        type: 'ok',
        text: isArabic ? `تم تحديث ${tenant.name}.` : `Updated plan & seats for ${tenant.name}.`,
      });
      await loadTenants();
    } catch (error) {
      setBanner({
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
    setBanner(null);
    try {
      await updatePlatformWorkspace(tenant.id, { status: nextStatus });
      setBanner({
        type: 'ok',
        text: isArabic
          ? `تم تغيير حالة ${tenant.name} إلى ${nextStatus}.`
          : `${tenant.name} is now ${nextStatus}.`,
      });
      await loadTenants();
    } catch (error) {
      setBanner({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to change workspace status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = tenants.filter((t) => t.status === 'ACTIVE').length;
  const suspendedCount = tenants.filter((t) => t.status !== 'ACTIVE').length;
  const totalUsedSeats = tenants.reduce((sum, t) => sum + t.seats.usedSeats, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-macq-orange">
            <ShieldCheck size={14} />
            <span>{isArabic ? 'لوحة مشغل Shiftly' : 'Shiftly Operator Control Plane'}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            {isArabic ? 'إدارة المنصة والعملاء' : 'Platform Tenants & Subscriptions'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isArabic
              ? 'التحكم الحصري لمالك منصة Shiftly في خطط الشركات، المقاعد، وحالة المستأجرين.'
              : 'Shiftly platform owner control over client workspaces, subscription plans, seat allocation, and tenant status.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTenants()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-macq-cardDark hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw size={14} />
          <span>{isArabic ? 'تحديث' : 'Refresh'}</span>
        </button>
      </div>

      {banner && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-semibold border ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-4">
          <p className="text-[11px] font-bold text-slate-500 uppercase">
            {isArabic ? 'إجمالي مساحات العمل' : 'Total Tenants'}
          </p>
          <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{tenants.length}</p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-4">
          <p className="text-[11px] font-bold text-slate-500 uppercase">
            {isArabic ? 'نشط' : 'Active'}
          </p>
          <p className="mt-1 text-2xl font-black text-emerald-600">{activeCount}</p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-4">
          <p className="text-[11px] font-bold text-slate-500 uppercase">
            {isArabic ? 'موقوف' : 'Suspended'}
          </p>
          <p className="mt-1 text-2xl font-black text-rose-600">{suspendedCount}</p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-4">
          <p className="text-[11px] font-bold text-slate-500 uppercase">
            {isArabic ? 'المقاعد المستخدمة' : 'Seats In Use'}
          </p>
          <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{totalUsedSeats}</p>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200/80 dark:border-macq-borderDark/60 p-4 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isArabic ? 'ابحث باسم الشركة أو المعرف...' : 'Search by company name or slug...'}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PlatformWorkspaceStatus | '')}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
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
          <p className="text-xs text-slate-500 py-6 text-center">
            {isArabic ? 'جاري تحميل العملاء...' : 'Loading tenants...'}
          </p>
        ) : tenants.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            {isArabic ? 'لا توجد مساحات عمل مطابقة.' : 'No matching workspaces found.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left rtl:text-right">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 uppercase">
                  <th className="py-2 pr-3">{isArabic ? 'مساحة العمل' : 'Workspace'}</th>
                  <th className="py-2 pr-3">{isArabic ? 'المالك' : 'Owner'}</th>
                  <th className="py-2 pr-3">{isArabic ? 'الخطة' : 'Plan'}</th>
                  <th className="py-2 pr-3">{isArabic ? 'المقاعد' : 'Seats'}</th>
                  <th className="py-2 pr-3">{isArabic ? 'الحالة' : 'Status'}</th>
                  <th className="py-2">{isArabic ? 'إجراء' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tenants.map((tenant) => {
                  const draft = drafts[tenant.id] ?? {
                    planCode: tenant.planCode,
                    seatsPurchased: String(tenant.seats.seatsPurchased),
                  };
                  const isCurrentSessionWs = session.workspace?.id === tenant.id;
                  return (
                    <tr key={tenant.id} className="align-middle">
                      <td className="py-3 pr-3">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{tenant.name}</span>
                          {isCurrentSessionWs && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-macq-orange/15 text-macq-orange font-bold">
                              {isArabic ? 'الحالي' : 'CURRENT'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tenant.slug} · {tenant.type}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-700 dark:text-slate-200">
                          {tenant.owner?.fullName ?? '—'}
                        </div>
                        <div className="text-[11px] text-slate-500">{tenant.owner?.email ?? '—'}</div>
                      </td>
                      <td className="py-3 pr-3">
                        <select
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
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                        >
                          {PLANS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {tenant.seats.usedSeats} /
                          </span>
                          <input
                            type="number"
                            min={Math.max(1, tenant.seats.usedSeats)}
                            value={draft.seatsPurchased}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [tenant.id]: { ...draft, seatsPurchased: e.target.value },
                              }))
                            }
                            className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                          />
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            tenant.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                        >
                          {tenant.status}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === tenant.id}
                            onClick={() => void handleSave(tenant)}
                            className="px-2.5 py-1.5 rounded-lg bg-macq-orange text-white font-bold hover:opacity-90 disabled:opacity-50"
                          >
                            {isArabic ? 'حفظ' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === tenant.id || isCurrentSessionWs}
                            onClick={() => void handleToggleStatus(tenant)}
                            title={
                              isCurrentSessionWs
                                ? 'Switch workspaces before suspending your active workspace'
                                : undefined
                            }
                            className={`px-2.5 py-1.5 rounded-lg font-bold border disabled:opacity-40 ${
                              tenant.status === 'ACTIVE'
                                ? 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300'
                                : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {tenant.status === 'ACTIVE'
                              ? isArabic
                                ? 'إيقاف'
                                : 'Suspend'
                              : isArabic
                                ? 'تفعيل'
                                : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
