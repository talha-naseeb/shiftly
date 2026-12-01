import React, { useState } from 'react';
import { Users } from 'lucide-react';
import {
  WorkspaceMemberRecord,
  WorkspaceMemberRole,
  WorkspaceMemberStatus,
} from '../../api/workspacesApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { selectClassName } from '../ui/FormControls';
import { EmptyState } from '../ui/StateNotice';
import { cn } from '../ui/cn';

export type MemberDraftMap = Record<
  string,
  { role: WorkspaceMemberRole; status: WorkspaceMemberStatus; reportsToMembershipId: string }
>;

interface WorkspaceMembersPanelProps {
  isArabic: boolean;
  workspaceName: string;
  members: WorkspaceMemberRecord[];
  memberDrafts: MemberDraftMap;
  setMemberDrafts: React.Dispatch<React.SetStateAction<MemberDraftMap>>;
  isOwner: boolean;
  busy: boolean;
  onSaveMember: (membershipId: string) => Promise<void>;
}

export const WorkspaceMembersPanel: React.FC<WorkspaceMembersPanelProps> = ({
  isArabic,
  workspaceName,
  members,
  memberDrafts,
  setMemberDrafts,
  isOwner,
  busy,
  onSaveMember,
}) => {
  const [memberStep, setMemberStep] = useState<'all' | 'active' | 'suspended'>('all');
  const activeCount = members.filter((m) => m.status === 'ACTIVE').length;
  const suspendedCount = members.filter((m) => m.status === 'SUSPENDED').length;
  const visibleMembers =
    memberStep === 'active'
      ? members.filter((m) => m.status === 'ACTIVE')
      : memberStep === 'suspended'
        ? members.filter((m) => m.status === 'SUSPENDED')
        : members;

  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-surface-subtle border border-line">
        {(
          [
            {
              id: 'all',
              en: `1. All Members (${members.length})`,
              ar: `1. جميع الأعضاء (${members.length})`,
            },
            {
              id: 'active',
              en: `2. Active (${activeCount})`,
              ar: `2. النشطون (${activeCount})`,
            },
            {
              id: 'suspended',
              en: `3. Suspended (${suspendedCount})`,
              ar: `3. المعلّقون (${suspendedCount})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMemberStep(tab.id)}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer',
              memberStep === tab.id
                ? 'bg-brand-900 dark:bg-brand-600 text-white shadow-sm'
                : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-card',
            )}
          >
            {isArabic ? tab.ar : tab.en}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader
          title={`${workspaceName} — ${isArabic ? 'الأعضاء والأدوار' : 'Members & Roles'}`}
          subtitle={
            isArabic
              ? 'إدارة صلاحيات الأعضاء وهيكل التقارير في هذه الشركة.'
              : 'Manage member roles, status, and reporting hierarchy for this company.'
          }
          action={
            <Badge tone="neutral" className="tabular-nums">
              {visibleMembers.length} {isArabic ? 'عضو' : 'members'}
            </Badge>
          }
        />

        <CardContent>
          {visibleMembers.length === 0 ? (
            <EmptyState
              icon={<Users size={20} />}
              title={
                memberStep === 'suspended'
                  ? isArabic
                    ? 'لا يوجد أعضاء معلّقون في مساحة العمل هذه.'
                    : 'No suspended members in this workspace.'
                  : isArabic
                    ? 'لا يوجد أعضاء في مساحة العمل هذه بعد.'
                    : 'No members in this workspace yet.'
              }
            />
          ) : (
            <>
              {/* Mobile Stacked Member Cards (< md) */}
              <div className="md:hidden space-y-3">
                {visibleMembers.map((m) => {
                const draft = memberDrafts[m.id] ?? {
                  role: m.role,
                  status: m.status,
                  reportsToMembershipId: m.reportsToMembershipId || '',
                };
                const rowLockedForNonOwner =
                  !isOwner && (m.role === 'OWNER' || m.role === 'HR_ADMIN');
                const memberName = m.user.fullName || `${m.user.firstName} ${m.user.lastName}`;
                return (
                  <div
                    key={`mobile-mem-${m.id}`}
                    className="rounded-xl border border-line bg-surface-subtle/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink-primary truncate">{memberName}</p>
                        <p className="text-xs text-ink-secondary truncate">{m.user.email}</p>
                      </div>
                      <Badge tone={draft.status === 'ACTIVE' ? 'success' : 'danger'}>
                        {draft.status}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                          {isArabic ? 'الدور' : 'Role'}
                        </label>
                        <select
                          aria-label={isArabic ? `الدور لـ ${memberName}` : `Role for ${memberName}`}
                          disabled={rowLockedForNonOwner}
                          value={draft.role}
                          onChange={(e) =>
                            setMemberDrafts((prev) => ({
                              ...prev,
                              [m.id]: { ...draft, role: e.target.value as WorkspaceMemberRole },
                            }))
                          }
                          className={cn(selectClassName, 'w-full')}
                        >
                          {(isOwner || m.role === 'OWNER') && <option value="OWNER">OWNER</option>}
                          {(isOwner || m.role === 'HR_ADMIN') && (
                            <option value="HR_ADMIN">HR_ADMIN</option>
                          )}
                          <option value="MANAGER">MANAGER</option>
                          <option value="EMPLOYEE">EMPLOYEE</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                          {isArabic ? 'الحالة' : 'Status'}
                        </label>
                        <select
                          aria-label={
                            isArabic ? `الحالة لـ ${memberName}` : `Status for ${memberName}`
                          }
                          disabled={rowLockedForNonOwner}
                          value={draft.status}
                          onChange={(e) =>
                            setMemberDrafts((prev) => ({
                              ...prev,
                              [m.id]: { ...draft, status: e.target.value as WorkspaceMemberStatus },
                            }))
                          }
                          className={cn(selectClassName, 'w-full')}
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                        {isArabic ? 'يرفع تقاريره إلى' : 'Reports To'}
                      </label>
                      <select
                        aria-label={
                          isArabic
                            ? `المدير المباشر لـ ${memberName}`
                            : `Reports to for ${memberName}`
                        }
                        disabled={rowLockedForNonOwner}
                        value={draft.reportsToMembershipId}
                        onChange={(e) =>
                          setMemberDrafts((prev) => ({
                            ...prev,
                            [m.id]: { ...draft, reportsToMembershipId: e.target.value },
                          }))
                        }
                        className={cn(selectClassName, 'w-full')}
                      >
                        <option value="">{isArabic ? 'بدون مدير' : 'None'}</option>
                        {members
                          .filter((other) => other.id !== m.id)
                          .map((other) => (
                            <option key={other.id} value={other.id}>
                              {other.user.firstName} {other.user.lastName} ({other.role})
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="flex justify-end pt-1">
                      <Button
                        variant="navy"
                        size="sm"
                        disabled={busy || rowLockedForNonOwner}
                        onClick={() => void onSaveMember(m.id)}
                      >
                        {isArabic ? 'حفظ' : 'Save'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[860px] text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-line bg-surface-subtle text-[11px] font-bold text-ink-muted uppercase tracking-wider">
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'العضو' : 'Member'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الدور' : 'Role'}</th>
                    <th className="py-2.5 px-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                    <th className="py-2.5 px-3 text-start">
                      {isArabic ? 'يرفع تقاريره إلى' : 'Reports To'}
                    </th>
                    <th className="py-2.5 px-3 text-end">{isArabic ? 'حفظ' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visibleMembers.map((m) => {
                    const draft = memberDrafts[m.id] ?? {
                      role: m.role,
                      status: m.status,
                      reportsToMembershipId: m.reportsToMembershipId || '',
                    };
                    const rowLockedForNonOwner =
                      !isOwner && (m.role === 'OWNER' || m.role === 'HR_ADMIN');
                    const memberName =
                      m.user.fullName || `${m.user.firstName} ${m.user.lastName}`;
                    return (
                      <tr key={m.id} className="hover:bg-surface-subtle/50 transition-colors">
                        <td className="py-3 pe-3 ps-3">
                          <div className="font-semibold text-ink-primary">{memberName}</div>
                          <div className="text-xs text-ink-secondary">{m.user.email}</div>
                        </td>
                        <td className="py-3 pe-3 ps-3">
                          <select
                            aria-label={
                              isArabic ? `الدور لـ ${memberName}` : `Role for ${memberName}`
                            }
                            disabled={rowLockedForNonOwner}
                            value={draft.role}
                            onChange={(e) =>
                              setMemberDrafts((prev) => ({
                                ...prev,
                                [m.id]: { ...draft, role: e.target.value as WorkspaceMemberRole },
                              }))
                            }
                            className={selectClassName}
                          >
                            {(isOwner || m.role === 'OWNER') && (
                              <option value="OWNER">OWNER</option>
                            )}
                            {(isOwner || m.role === 'HR_ADMIN') && (
                              <option value="HR_ADMIN">HR_ADMIN</option>
                            )}
                            <option value="MANAGER">MANAGER</option>
                            <option value="EMPLOYEE">EMPLOYEE</option>
                          </select>
                        </td>
                        <td className="py-3 pe-3 ps-3">
                          <select
                            aria-label={
                              isArabic ? `الحالة لـ ${memberName}` : `Status for ${memberName}`
                            }
                            disabled={rowLockedForNonOwner}
                            value={draft.status}
                            onChange={(e) =>
                              setMemberDrafts((prev) => ({
                                ...prev,
                                [m.id]: {
                                  ...draft,
                                  status: e.target.value as WorkspaceMemberStatus,
                                },
                              }))
                            }
                            className={selectClassName}
                          >
                            <option value="ACTIVE">ACTIVE</option>
                            <option value="SUSPENDED">SUSPENDED</option>
                          </select>
                        </td>
                        <td className="py-3 pe-3 ps-3">
                          <select
                            aria-label={
                              isArabic
                                ? `المدير المباشر لـ ${memberName}`
                                : `Reports to for ${memberName}`
                            }
                            disabled={rowLockedForNonOwner}
                            value={draft.reportsToMembershipId}
                            onChange={(e) =>
                              setMemberDrafts((prev) => ({
                                ...prev,
                                [m.id]: { ...draft, reportsToMembershipId: e.target.value },
                              }))
                            }
                            className={cn(selectClassName, 'max-w-[190px] w-full')}
                          >
                            <option value="">{isArabic ? 'بدون مدير' : 'None'}</option>
                            {members
                              .filter((other) => other.id !== m.id)
                              .map((other) => (
                                <option key={other.id} value={other.id}>
                                  {other.user.firstName} {other.user.lastName} ({other.role})
                                </option>
                              ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 text-end">
                          <Button
                            variant="navy"
                            size="sm"
                            disabled={busy || rowLockedForNonOwner}
                            onClick={() => void onSaveMember(m.id)}
                          >
                            {isArabic ? 'حفظ' : 'Save'}
                          </Button>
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
