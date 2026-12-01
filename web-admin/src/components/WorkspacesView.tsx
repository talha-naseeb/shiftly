import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  KeyRound,
  MailPlus,
  RefreshCw,
  Users,
} from 'lucide-react';
import { AdminWorkspaceSummary, UserSession } from '../api/adminSession';
import { ApiError } from '../api/client';
import {
  acceptWorkspaceInvite,
  convertPersonalWorkspaceToBusiness,
  createWorkspace,
  createWorkspaceInvite,
  fetchCurrentWorkspace,
  fetchMyWorkspaces,
  fetchWorkspaceInvites,
  fetchWorkspaceMembers,
  fetchWorkspaceSso,
  revokeWorkspaceInvite,
  switchAdminWorkspace,
  updateCurrentWorkspace,
  updateWorkspaceMember,
  upsertWorkspaceSso,
  upsertWorkspaceSsoGroupMappings,
  WorkspaceInviteRecord,
  WorkspaceListItem,
  WorkspaceMemberRecord,
  WorkspaceMemberRole,
  WorkspaceSsoConfigResponse,
} from '../api/workspacesApi';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { PageHeader } from './ui/PageHeader';
import { StateNotice } from './ui/StateNotice';
import { cn } from './ui/cn';
import { useToast } from './ui/ToastProvider';
import { WorkspaceInvitesPanel } from './workspaces/WorkspaceInvitesPanel';
import { MemberDraftMap, WorkspaceMembersPanel } from './workspaces/WorkspaceMembersPanel';
import { OverviewPartition, WorkspaceOverviewPanel } from './workspaces/WorkspaceOverviewPanel';
import { SsoGroupRow, WorkspaceSsoPanel } from './workspaces/WorkspaceSsoPanel';

interface WorkspacesViewProps {
  isArabic: boolean;
  session: UserSession;
  onSessionChanged: (nextSession: UserSession) => void;
}

type WorkspaceSubTab = 'overview' | 'members' | 'invites' | 'sso';

export const WorkspacesView: React.FC<WorkspacesViewProps> = ({
  isArabic,
  session,
  onSessionChanged,
}) => {
  const isPlatformAdmin = Boolean(session.user.isPlatformAdmin);
  const [subTab, setSubTab] = useState<WorkspaceSubTab>('overview');
  const [overviewPartition, setOverviewPartition] = useState<OverviewPartition>(
    isPlatformAdmin ? 'switcher' : 'settings',
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<{ text: string } | null>(null);
  const toast = useToast();
  // Action outcomes float as toasts; only the loader failure stays inline in the
  // section it affects.
  const notifyAction = useCallback(
    (next: { type: 'ok' | 'err'; text: string } | null) => {
      if (next) toast.notify(next.text, next.type === 'ok' ? 'success' : 'error');
    },
    [toast],
  );

  const [workspaces, setWorkspaces] = useState<WorkspaceListItem[]>([]);
  const [current, setCurrent] = useState<WorkspaceListItem | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [invites, setInvites] = useState<WorkspaceInviteRecord[]>([]);
  const [ssoConfig, setSsoConfig] = useState<WorkspaceSsoConfigResponse | null>(null);

  // Settings form
  const [wsName, setWsName] = useState('');
  const [wsNameAr, setWsNameAr] = useState('');
  const [wsCountry, setWsCountry] = useState('SA');
  const [wsTimezone, setWsTimezone] = useState('Asia/Riyadh');
  const [wsCurrency, setWsCurrency] = useState('SAR');
  const [wsPolicy, setWsPolicy] =
    useState<NonNullable<AdminWorkspaceSummary['leaveApprovalPolicy']>>('MANAGER_THEN_HR');
  const [wsPlan, setWsPlan] = useState<AdminWorkspaceSummary['planCode']>('ENTERPRISE');
  const [wsSeats, setWsSeats] = useState('250');

  // Create workspace form
  const [newWsType, setNewWsType] = useState<'BUSINESS' | 'PERSONAL'>('BUSINESS');
  const [newWsName, setNewWsName] = useState('');
  const [newWsPlan, setNewWsPlan] = useState<AdminWorkspaceSummary['planCode']>('BUSINESS_STARTER');

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceMemberRole>('EMPLOYEE');
  const [inviteTitle, setInviteTitle] = useState('');
  const [inviteDept, setInviteDept] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [acceptTokenInput, setAcceptTokenInput] = useState('');

  // Member edits map
  const [memberDrafts, setMemberDrafts] = useState<MemberDraftMap>({});

  // SSO form
  const [ssoProvider, setSsoProvider] = useState<'MICROSOFT' | 'GOOGLE'>('MICROSOFT');
  const [ssoDomain, setSsoDomain] = useState('');
  const [ssoTenantId, setSsoTenantId] = useState('');
  const [ssoClientId, setSsoClientId] = useState('');
  const [ssoClientSecret, setSsoClientSecret] = useState('');
  const [ssoEnforced, setSsoEnforced] = useState(false);
  const [ssoAutoProvision, setSsoAutoProvision] = useState(false);
  const [ssoAllowHrMapping, setSsoAllowHrMapping] = useState(false);
  const [ssoDefaultRole, setSsoDefaultRole] = useState<WorkspaceMemberRole>('EMPLOYEE');
  const [ssoStatus, setSsoStatus] = useState<'NOT_CONFIGURED' | 'DRAFT' | 'VERIFIED' | 'ERROR'>(
    'DRAFT',
  );
  const [groupRows, setGroupRows] = useState<SsoGroupRow[]>([]);

  const [switchedSession, setSwitchedSession] = useState<UserSession | null>(null);
  const activeSession = switchedSession ?? session;
  const currentRole =
    current?.membership?.role ?? activeSession.membership?.role ?? 'HR_ADMIN';
  const isOwner = currentRole === 'OWNER';
  const canManageAdmin = currentRole === 'OWNER' || currentRole === 'HR_ADMIN';
  const loadSeqRef = useRef(0);
  const prevWorkspaceIdRef = useRef<string | null>(null);

  useEffect(() => {
    setSwitchedSession(null);
  }, [session]);

  const resetSsoForm = useCallback(() => {
    setSsoProvider('MICROSOFT');
    setSsoDomain('');
    setSsoTenantId('');
    setSsoClientId('');
    setSsoClientSecret('');
    setSsoEnforced(false);
    setSsoAutoProvision(false);
    setSsoAllowHrMapping(false);
    setSsoDefaultRole('EMPLOYEE');
    setSsoStatus('DRAFT');
    setGroupRows([]);
  }, []);

  const resetTenantDrafts = useCallback(() => {
    resetSsoForm();
    setIssuedToken(null);
    setInviteEmail('');
    setInviteTitle('');
    setInviteDept('');
    setInviteRole('EMPLOYEE');
  }, [resetSsoForm]);

  const resetWorkspaceViewState = useCallback(() => {
    setCurrent(null);
    setMembers([]);
    setMemberDrafts({});
    setSsoConfig(null);
    setInvites([]);
    setWsName('');
    setWsNameAr('');
    setWsCountry('SA');
    setWsTimezone('Asia/Riyadh');
    setWsCurrency('SAR');
    setWsPolicy('MANAGER_THEN_HR');
    setWsPlan('ENTERPRISE');
    setWsSeats('250');
    resetTenantDrafts();
  }, [resetTenantDrafts]);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [wsList, cur] = await Promise.all([fetchMyWorkspaces(), fetchCurrentWorkspace()]);
      if (loadSeqRef.current !== seq) return;
      if (prevWorkspaceIdRef.current !== null && prevWorkspaceIdRef.current !== cur.workspace.id) {
        setMembers([]);
        setMemberDrafts({});
        setInvites([]);
        setSsoConfig(null);
        resetTenantDrafts();
      }
      prevWorkspaceIdRef.current = cur.workspace.id;
      setWorkspaces(wsList);
      setCurrent(cur);
      setWsName(cur.workspace.name || '');
      setWsNameAr(cur.workspace.nameAr || '');
      setWsCountry(cur.workspace.country || 'SA');
      setWsTimezone(cur.workspace.timezone || 'Asia/Riyadh');
      setWsCurrency(cur.workspace.currency || 'SAR');
      setWsPolicy(cur.workspace.leaveApprovalPolicy || 'MANAGER_THEN_HR');
      setWsPlan(cur.workspace.planCode);
      setWsSeats(String(cur.seats?.seatsPurchased ?? cur.entitlements.maxSeats));

      const memList = await fetchWorkspaceMembers();
      if (loadSeqRef.current !== seq) return;
      setMembers(memList);
      const drafts: MemberDraftMap = {};
      for (const m of memList) {
        drafts[m.id] = {
          role: m.role,
          status: m.status,
          reportsToMembershipId: m.reportsToMembershipId || '',
        };
      }
      setMemberDrafts(drafts);

      if (cur.membership.role === 'OWNER' || cur.membership.role === 'HR_ADMIN') {
        const [invList, ssoRes] = await Promise.all([
          fetchWorkspaceInvites().catch(() => [] as WorkspaceInviteRecord[]),
          isPlatformAdmin ? fetchWorkspaceSso().catch(() => null) : Promise.resolve(null),
        ]);
        if (loadSeqRef.current !== seq) return;
        setInvites(invList);
        setSsoConfig(ssoRes);
        if (ssoRes) {
          setSsoProvider(ssoRes.connection.provider);
          setSsoDomain(ssoRes.connection.domain || '');
          setSsoTenantId(ssoRes.connection.tenantId || '');
          setSsoClientId(ssoRes.connection.clientId || '');
          setSsoClientSecret('');
          setSsoEnforced(ssoRes.connection.enforced);
          setSsoAutoProvision(ssoRes.connection.autoProvision);
          setSsoAllowHrMapping(ssoRes.connection.allowHrGroupMapping);
          setSsoDefaultRole(ssoRes.connection.defaultRole);
          setSsoStatus(ssoRes.connection.status);
          setGroupRows(
            ssoRes.groupMappings.map((g) => ({
              providerGroupId: g.providerGroupId,
              providerGroupName: g.providerGroupName,
              role: g.role,
            })),
          );
        } else {
          resetSsoForm();
        }
      } else {
        setInvites([]);
        setSsoConfig(null);
        resetSsoForm();
      }
    } catch (error) {
      if (loadSeqRef.current !== seq) return;
      setLoadError({
        text: error instanceof ApiError ? error.message : 'Unable to load workspace details.',
      });
    } finally {
      if (loadSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [isPlatformAdmin, resetSsoForm, resetTenantDrafts]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!isPlatformAdmin) {
      setOverviewPartition('settings');
      setSubTab((prev) => (prev === 'sso' ? 'overview' : prev));
    }
  }, [isPlatformAdmin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const inviteParam = new URLSearchParams(window.location.search).get('invite');
    if (inviteParam) {
      setSubTab('invites');
      setAcceptTokenInput(inviteParam);
    }
  }, []);

  const handleSwitch = async (workspaceId: string) => {
    setBusy(true);
    try {
      const nextSession = await switchAdminWorkspace(workspaceId);
      onSessionChanged(nextSession);
      setSwitchedSession(nextSession);
      resetWorkspaceViewState();
      prevWorkspaceIdRef.current = nextSession.workspace?.id ?? null;
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم التبديل إلى ${nextSession.workspace?.name ?? ''}`
          : `Switched active workspace to ${nextSession.workspace?.name ?? workspaceId}.`,
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to switch workspace.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newWsName.trim().length < 2) {
      notifyAction({
        type: 'err',
        text: isArabic
          ? 'اسم مساحة العمل مطلوب (حرفان على الأقل).'
          : 'Workspace name must be at least 2 characters.',
      });
      return;
    }
    setBusy(true);
    try {
      const created = await createWorkspace({
        type: newWsType,
        name: newWsName.trim(),
        planCode:
          newWsType === 'PERSONAL'
            ? 'INDIVIDUAL_FREE'
            : newWsPlan.startsWith('INDIVIDUAL')
              ? 'BUSINESS_STARTER'
              : newWsPlan,
      });
      setNewWsName('');
      const nextSession = await switchAdminWorkspace(created.workspace.id);
      onSessionChanged(nextSession);
      setSwitchedSession(nextSession);
      resetWorkspaceViewState();
      prevWorkspaceIdRef.current = nextSession.workspace?.id ?? null;
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم إنشاء "${created.workspace.name}" والتبديل إليه.`
          : `Created "${created.workspace.name}" and switched into it.`,
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to create workspace.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateCurrentWorkspace({
        name: wsName.trim(),
        nameAr: wsNameAr.trim() || undefined,
        country: wsCountry.trim(),
        timezone: wsTimezone.trim(),
        currency: wsCurrency.trim(),
        leaveApprovalPolicy: wsPolicy,
        ...(isPlatformAdmin && isOwner
          ? { planCode: wsPlan, seatsPurchased: Number(wsSeats) || undefined }
          : {}),
      });
      notifyAction({
        type: 'ok',
        text: isArabic ? 'تم حفظ إعدادات مساحة العمل.' : 'Workspace settings updated.',
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to save workspace settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConvertBusiness = async () => {
    if (!current) return;
    setBusy(true);
    try {
      await convertPersonalWorkspaceToBusiness(current.workspace.id, {
        name: wsName.trim() || `${current.workspace.name} Business`,
        planCode: 'BUSINESS_STARTER',
        seatsPurchased: 10,
      });
      notifyAction({
        type: 'ok',
        text: isArabic ? 'تمت الترقية إلى مساحة عمل للأعمال.' : 'Workspace converted to Business.',
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Could not convert workspace.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMember = async (membershipId: string) => {
    const draft = memberDrafts[membershipId];
    if (!draft) return;
    setBusy(true);
    try {
      await updateWorkspaceMember(membershipId, {
        role: draft.role,
        status: draft.status,
        reportsToMembershipId: draft.reportsToMembershipId || null,
      });
      notifyAction({
        type: 'ok',
        text: isArabic ? 'تم تحديث بيانات العضو.' : 'Member updated.',
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to update member.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setIssuedToken(null);
    try {
      const res = await createWorkspaceInvite({
        email: inviteEmail.trim(),
        role: inviteRole,
        jobTitle: inviteTitle.trim() || undefined,
        department: inviteDept.trim() || undefined,
      });
      setIssuedToken(res.inviteToken);
      setInviteEmail('');
      setInviteTitle('');
      setInviteDept('');
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم إنشاء دعوة لـ ${res.invite.email}.`
          : `Invitation created for ${res.invite.email}.`,
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to send invitation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setBusy(true);
    try {
      await revokeWorkspaceInvite(inviteId);
      notifyAction({
        type: 'ok',
        text: isArabic ? 'تم إلغاء الدعوة.' : 'Invitation revoked.',
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Failed to revoke invitation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const rawInput = acceptTokenInput.trim();
      const match = rawInput.match(/[?&]invite=([^&]+)/);
      const tokenToAccept = match ? decodeURIComponent(match[1]) : rawInput;
      const res = await acceptWorkspaceInvite(tokenToAccept);
      setAcceptTokenInput('');
      notifyAction({
        type: 'ok',
        text: isArabic
          ? `تم قبول الدعوة إلى ${res.workspace?.name ?? ''}.`
          : `Joined ${res.workspace?.name ?? 'workspace'}. You can switch into it above.`,
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to accept invitation.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSso = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await upsertWorkspaceSso({
        provider: ssoProvider,
        domain: ssoDomain.trim() || undefined,
        tenantId: ssoTenantId.trim() || undefined,
        clientId: ssoClientId.trim() || undefined,
        ...(ssoClientSecret.trim() ? { clientSecret: ssoClientSecret.trim() } : {}),
        enforced: ssoEnforced,
        autoProvision: ssoAutoProvision,
        allowHrGroupMapping: ssoAllowHrMapping,
        defaultRole: ssoDefaultRole,
        status: ssoStatus,
      });
      await upsertWorkspaceSsoGroupMappings(
        groupRows.filter((r) => r.providerGroupId.trim() && r.providerGroupName.trim()),
      );
      setSsoClientSecret('');
      notifyAction({
        type: 'ok',
        text: isArabic
          ? 'تم حفظ إعدادات الدخول الموحد.'
          : 'SSO configuration and group mappings saved.',
      });
      await loadAll();
    } catch (error) {
      notifyAction({
        type: 'err',
        text: error instanceof ApiError ? error.message : 'Unable to save SSO settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const activeWorkspaceName =
    current?.workspace.name ?? activeSession.workspace?.name ?? (isArabic ? 'الشركة' : 'Company');

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          isPlatformAdmin
            ? isArabic
              ? 'مساحات العمل والدخول الموحد (SaaS)'
              : 'Workspaces, Seats & SSO'
            : isArabic
              ? `إعدادات الشركة والفريق — ${activeWorkspaceName}`
              : `${activeWorkspaceName} — Settings & Team`
        }
        subtitle={
          isPlatformAdmin
            ? isArabic
              ? 'إدارة مساحات العمل متعددة المستأجرين، المقاعد، الدعوات، وسياسات الدخول الموحد.'
              : 'Manage multi-tenant workspaces, memberships, seat billing, invitations, and per-tenant SSO.'
            : isArabic
              ? 'إدارة إعدادات شركتك، الأعضاء والأدوار، وروابط دعوات الفريق.'
              : 'Manage your company settings, team members & roles, and shareable team invitation links.'
        }
        badge={
          <Badge tone={isPlatformAdmin ? 'brand' : 'info'}>
            {isPlatformAdmin ? 'Platform Owner' : currentRole}
          </Badge>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAll()}
            disabled={loading || busy}
          >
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

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              id: 'overview' as const,
              labelEn: isPlatformAdmin ? 'Workspaces & Plan' : 'Company Settings',
              labelAr: isPlatformAdmin ? 'مساحات العمل والخطة' : 'إعدادات الشركة',
              icon: Building2,
            },
            {
              id: 'members' as const,
              labelEn: 'Members & Roles',
              labelAr: 'الأعضاء والأدوار',
              icon: Users,
            },
            {
              id: 'invites' as const,
              labelEn: isPlatformAdmin ? 'Invitations' : 'Team Invitations',
              labelAr: isPlatformAdmin ? 'الدعوات' : 'دعوات الفريق',
              icon: MailPlus,
            },
            ...(isPlatformAdmin
              ? [
                  {
                    id: 'sso' as const,
                    labelEn: 'SSO & Group Mapping',
                    labelAr: 'الدخول الموحد (SSO)',
                    icon: KeyRound,
                  },
                ]
              : []),
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={cn(
                'min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400',
                active
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-surface-card text-ink-secondary border border-line hover:bg-surface-subtle hover:text-ink-primary',
              )}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{isArabic ? tab.labelAr : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'overview' && (
        <WorkspaceOverviewPanel
          isArabic={isArabic}
          isPlatformAdmin={isPlatformAdmin}
          isOwner={isOwner}
          canManageAdmin={canManageAdmin}
          busy={busy}
          overviewPartition={overviewPartition}
          setOverviewPartition={setOverviewPartition}
          current={current}
          activeSession={activeSession}
          workspaces={workspaces}
          onSwitch={handleSwitch}
          onConvertBusiness={handleConvertBusiness}
          onSaveSettings={handleSaveSettings}
          onCreateWorkspace={handleCreateWorkspace}
          wsName={wsName}
          setWsName={setWsName}
          wsNameAr={wsNameAr}
          setWsNameAr={setWsNameAr}
          wsCountry={wsCountry}
          setWsCountry={setWsCountry}
          wsTimezone={wsTimezone}
          setWsTimezone={setWsTimezone}
          wsCurrency={wsCurrency}
          setWsCurrency={setWsCurrency}
          wsPolicy={wsPolicy}
          setWsPolicy={setWsPolicy}
          wsPlan={wsPlan}
          setWsPlan={setWsPlan}
          wsSeats={wsSeats}
          setWsSeats={setWsSeats}
          newWsType={newWsType}
          setNewWsType={setNewWsType}
          newWsName={newWsName}
          setNewWsName={setNewWsName}
          newWsPlan={newWsPlan}
          setNewWsPlan={setNewWsPlan}
        />
      )}

      {subTab === 'members' && (
        <WorkspaceMembersPanel
          isArabic={isArabic}
          workspaceName={activeWorkspaceName}
          members={members}
          memberDrafts={memberDrafts}
          setMemberDrafts={setMemberDrafts}
          isOwner={isOwner}
          busy={busy}
          onSaveMember={handleSaveMember}
        />
      )}

      {subTab === 'invites' && (
        <WorkspaceInvitesPanel
          isArabic={isArabic}
          isOwner={isOwner}
          busy={busy}
          inviteEmail={inviteEmail}
          setInviteEmail={setInviteEmail}
          inviteRole={inviteRole}
          setInviteRole={setInviteRole}
          inviteTitle={inviteTitle}
          setInviteTitle={setInviteTitle}
          inviteDept={inviteDept}
          setInviteDept={setInviteDept}
          issuedToken={issuedToken}
          acceptTokenInput={acceptTokenInput}
          setAcceptTokenInput={setAcceptTokenInput}
          invites={invites}
          onSendInvite={handleSendInvite}
          onAcceptInvite={handleAcceptInvite}
          onRevokeInvite={handleRevokeInvite}
        />
      )}

      {subTab === 'sso' && isPlatformAdmin && (
        <WorkspaceSsoPanel
          isArabic={isArabic}
          isOwner={isOwner}
          busy={busy}
          ssoConfig={ssoConfig}
          ssoProvider={ssoProvider}
          setSsoProvider={setSsoProvider}
          ssoDomain={ssoDomain}
          setSsoDomain={setSsoDomain}
          ssoStatus={ssoStatus}
          setSsoStatus={setSsoStatus}
          ssoTenantId={ssoTenantId}
          setSsoTenantId={setSsoTenantId}
          ssoClientId={ssoClientId}
          setSsoClientId={setSsoClientId}
          ssoClientSecret={ssoClientSecret}
          setSsoClientSecret={setSsoClientSecret}
          ssoEnforced={ssoEnforced}
          setSsoEnforced={setSsoEnforced}
          ssoAutoProvision={ssoAutoProvision}
          setSsoAutoProvision={setSsoAutoProvision}
          ssoAllowHrMapping={ssoAllowHrMapping}
          setSsoAllowHrMapping={setSsoAllowHrMapping}
          ssoDefaultRole={ssoDefaultRole}
          setSsoDefaultRole={setSsoDefaultRole}
          groupRows={groupRows}
          setGroupRows={setGroupRows}
          onSaveSso={handleSaveSso}
        />
      )}
    </div>
  );
};
