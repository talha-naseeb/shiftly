import React, { useId, useState } from 'react';
import { Check, Copy, MailPlus } from 'lucide-react';
import { WorkspaceInviteRecord, WorkspaceMemberRole } from '../../api/workspacesApi';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { FormField, inputClassName, selectClassName } from '../ui/FormControls';
import { EmptyState } from '../ui/StateNotice';
import { cn } from '../ui/cn';

interface WorkspaceInvitesPanelProps {
  isArabic: boolean;
  isOwner: boolean;
  busy: boolean;
  inviteEmail: string;
  setInviteEmail: (v: string) => void;
  inviteRole: WorkspaceMemberRole;
  setInviteRole: (v: WorkspaceMemberRole) => void;
  inviteTitle: string;
  setInviteTitle: (v: string) => void;
  inviteDept: string;
  setInviteDept: (v: string) => void;
  issuedToken: string | null;
  acceptTokenInput: string;
  setAcceptTokenInput: (v: string) => void;
  invites: WorkspaceInviteRecord[];
  onSendInvite: (e: React.FormEvent) => Promise<void>;
  onAcceptInvite: (e: React.FormEvent) => Promise<void>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
}

export const WorkspaceInvitesPanel: React.FC<WorkspaceInvitesPanelProps> = ({
  isArabic,
  isOwner,
  busy,
  inviteEmail,
  setInviteEmail,
  inviteRole,
  setInviteRole,
  inviteTitle,
  setInviteTitle,
  inviteDept,
  setInviteDept,
  issuedToken,
  acceptTokenInput,
  setAcceptTokenInput,
  invites,
  onSendInvite,
  onAcceptInvite,
  onRevokeInvite,
}) => {
  const emailId = useId();
  const roleId = useId();
  const titleId = useId();
  const deptId = useId();
  const tokenId = useId();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [inviteStep, setInviteStep] = useState<'send' | 'list' | 'accept'>(() =>
    acceptTokenInput.trim().length > 0 ? 'accept' : 'send',
  );

  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-surface-subtle border border-line">
        {(
          [
            {
              id: 'send',
              en: '1. Send Invitation',
              ar: '1. إرسال دعوة',
            },
            {
              id: 'list',
              en: `2. Workspace Invitations (${invites.length})`,
              ar: `2. سجل الدعوات (${invites.length})`,
            },
            {
              id: 'accept',
              en: '3. Accept Invite Token',
              ar: '3. قبول دعوة برمز',
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setInviteStep(tab.id)}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer',
              inviteStep === tab.id
                ? 'bg-brand-900 dark:bg-brand-600 text-white shadow-sm'
                : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-card',
            )}
          >
            {isArabic ? tab.ar : tab.en}
          </button>
        ))}
      </div>

      <Card padding="md" className={cn('max-w-2xl space-y-4', inviteStep !== 'send' && 'hidden')}>
          <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
            {isArabic ? 'دعوة عضو جديد' : 'Invite Teammate'}
          </h2>
          <form onSubmit={(e) => void onSendInvite(e)} className="space-y-3">
            <FormField
              label={isArabic ? 'البريد الإلكتروني للعضو' : 'Teammate Email'}
              htmlFor={emailId}
              required
            >
              <input
                id={emailId}
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com"
                className={inputClassName}
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <FormField label={isArabic ? 'الدور' : 'Role'} htmlFor={roleId}>
                <select
                  id={roleId}
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as WorkspaceMemberRole)}
                  className={cn(selectClassName, 'w-full')}
                >
                  <option value="EMPLOYEE">EMPLOYEE</option>
                  <option value="MANAGER">MANAGER</option>
                  {isOwner && <option value="HR_ADMIN">HR_ADMIN</option>}
                  {isOwner && <option value="OWNER">OWNER</option>}
                </select>
              </FormField>

              <FormField label={isArabic ? 'المسمى الوظيفي' : 'Job Title'} htmlFor={titleId}>
                <input
                  id={titleId}
                  type="text"
                  value={inviteTitle}
                  onChange={(e) => setInviteTitle(e.target.value)}
                  placeholder={isArabic ? 'المسمى الوظيفي' : 'Job title'}
                  className={inputClassName}
                />
              </FormField>

              <FormField label={isArabic ? 'القسم' : 'Department'} htmlFor={deptId}>
                <input
                  id={deptId}
                  type="text"
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                  placeholder={isArabic ? 'القسم' : 'Department'}
                  className={inputClassName}
                />
              </FormField>
            </div>

            <Button type="submit" variant="primary" size="md" disabled={busy} className="w-full">
              {isArabic ? 'إرسال الدعوة' : 'Send Invitation'}
            </Button>
          </form>

          {issuedToken &&
            (() => {
              const inviteUrl =
                typeof window !== 'undefined'
                  ? `${window.location.origin}/?invite=${issuedToken}`
                  : `/?invite=${issuedToken}`;
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10 p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    {isArabic
                      ? 'رابط الدعوة القابل للمشاركة (انسخه وأرسله للعضو):'
                      : 'Shareable Invite Link (one-click copy):'}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-xs font-mono break-all text-ink-primary">{inviteUrl}</code>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-shrink-0"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(inviteUrl)
                          ?.then(() => {
                            setCopiedUrl(true);
                            window.setTimeout(() => setCopiedUrl(false), 2000);
                          })
                          ?.catch(() => {});
                      }}
                      title={isArabic ? 'نسخ رابط الدعوة' : 'Copy invite link'}
                    >
                      {copiedUrl ? (
                        <>
                          <Check
                            size={13}
                            className="text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                          <span>{isArabic ? 'تم النسخ' : 'Copied'}</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} aria-hidden="true" />
                          <span>{isArabic ? 'نسخ الرابط' : 'Copy Link'}</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              );
            })()}
        </Card>

      <Card padding="md" className={cn('space-y-3', inviteStep !== 'list' && 'hidden')}>
          <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
            {isArabic ? 'سجل الدعوات' : 'Workspace Invitations'}
          </h2>
          {invites.length === 0 ? (
            <EmptyState
              icon={<MailPlus size={20} />}
              title={isArabic ? 'لا توجد دعوات بعد.' : 'No invitations found for this workspace.'}
            />
          ) : (
            <div className="space-y-2.5">
              {invites.map((inv) => {
                const status = inv.acceptedAt
                  ? 'ACCEPTED'
                  : inv.revokedAt
                    ? 'REVOKED'
                    : 'PENDING';
                return (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-line bg-surface-subtle/40"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink-primary truncate">{inv.email}</p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-xs text-ink-secondary">{inv.role}</span>
                        <Badge
                          tone={
                            status === 'ACCEPTED'
                              ? 'success'
                              : status === 'REVOKED'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {status}
                        </Badge>
                      </div>
                    </div>
                    {status === 'PENDING' && (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={() => void onRevokeInvite(inv.id)}
                      >
                        {isArabic ? 'إلغاء' : 'Revoke'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

      <Card padding="md" className={cn('max-w-2xl space-y-4', inviteStep !== 'accept' && 'hidden')}>
          <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
            {isArabic ? 'قبول دعوة عبر الرابط أو الرمز' : 'Accept an Invite Link or Token'}
          </h2>
          <form onSubmit={(e) => void onAcceptInvite(e)} className="space-y-3">
            <FormField
              label={isArabic ? 'رابط الدعوة أو الرمز' : 'Invite Link or Token'}
              htmlFor={tokenId}
            >
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id={tokenId}
                  type="text"
                  value={acceptTokenInput}
                  onChange={(e) => setAcceptTokenInput(e.target.value)}
                  placeholder={isArabic ? 'الصق رابط الدعوة أو الرمز' : 'Paste invite link or token'}
                  className={cn(inputClassName, 'flex-1')}
                />
                <Button type="submit" variant="navy" size="md" disabled={busy}>
                  {isArabic ? 'قبول' : 'Join'}
                </Button>
              </div>
            </FormField>
          </form>
        </Card>
    </div>
  );
};
