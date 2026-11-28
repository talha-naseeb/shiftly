import { AdminWorkspaceSummary } from '../../api/adminSession';

export const PLANS: AdminWorkspaceSummary['planCode'][] = [
  'INDIVIDUAL_FREE',
  'INDIVIDUAL_PRO',
  'BUSINESS_STARTER',
  'BUSINESS_GROWTH',
  'ENTERPRISE',
];

export const PLAN_LABELS: Record<AdminWorkspaceSummary['planCode'], string> = {
  INDIVIDUAL_FREE: 'Individual Free',
  INDIVIDUAL_PRO: 'Individual Pro',
  BUSINESS_STARTER: 'Business Starter',
  BUSINESS_GROWTH: 'Business Growth',
  ENTERPRISE: 'Enterprise',
};

export const APPROVAL_POLICIES: NonNullable<AdminWorkspaceSummary['leaveApprovalPolicy']>[] = [
  'MANAGER_ONLY',
  'MANAGER_THEN_HR',
];

export const POLICY_LABELS: Record<string, { en: string; ar: string }> = {
  MANAGER_ONLY: {
    en: 'Manager Approval Only (1-Step)',
    ar: 'موافقة المدير فقط (خطوة واحدة)',
  },
  MANAGER_THEN_HR: {
    en: 'Manager → HR Approval (2-Step)',
    ar: 'المدير ثم الموارد البشرية (خطوتان)',
  },
};
