import type { AdminTab } from './components/Sidebar';

export const LOGIN_PATH = '/workspace/login';

const VALID_TABS: readonly AdminTab[] = [
  'overview',
  'attendance',
  'branches',
  'leaves',
  'employees',
  'payroll',
  'performance',
  'workspaces',
  'platform',
  'logs',
];

function resolveTabSegment(segment?: string): AdminTab | null {
  if (!segment) return null;
  if (segment === 'dashboard' || segment === 'home' || segment === 'overview') {
    return 'overview';
  }
  if (segment === 'audit-logs') {
    return 'logs';
  }
  if ((VALID_TABS as readonly string[]).includes(segment)) {
    return segment as AdminTab;
  }
  return null;
}

export function normalizeWorkspaceSlug(slug?: string | null): string | null {
  if (!slug) return null;
  const cleaned = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || null;
}

export function tabFromPath(pathname: string): AdminTab {
  const segments = pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  if (segments.length === 0) return 'overview';
  if (segments[0] === 'workspace' && segments[1] === 'login') return 'overview';

  const direct = resolveTabSegment(segments[0]);
  if (direct) return direct;

  // Dynamic tenant route: /:workspaceSlug/:tab (e.g. /macquires/attendance)
  return resolveTabSegment(segments[1]) ?? 'overview';
}

export function pathForTab(tab: AdminTab, workspaceSlug?: string | null): string {
  const base = tab === 'overview' ? 'dashboard' : tab;
  if (tab === 'platform') {
    return '/platform';
  }
  const slug = normalizeWorkspaceSlug(workspaceSlug);
  return slug ? `/${slug}/${base}` : `/${base}`;
}
