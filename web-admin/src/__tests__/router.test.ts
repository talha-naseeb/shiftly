import { describe, expect, it } from 'vitest';
import { LOGIN_PATH, pathForTab, tabFromPath } from '../router';

describe('admin router helpers', () => {
  it('resolves valid route paths to their corresponding admin tab', () => {
    expect(tabFromPath('/dashboard')).toBe('overview');
    expect(tabFromPath('/home')).toBe('overview');
    expect(tabFromPath('/overview')).toBe('overview');
    expect(tabFromPath('/employees')).toBe('employees');
    expect(tabFromPath('/attendance')).toBe('attendance');
    expect(tabFromPath('/branches')).toBe('branches');
    expect(tabFromPath('/leaves')).toBe('leaves');
    expect(tabFromPath('/payroll')).toBe('payroll');
    expect(tabFromPath('/workspaces')).toBe('workspaces');
    expect(tabFromPath('/platform')).toBe('platform');
    expect(tabFromPath('/logs')).toBe('logs');
    expect(tabFromPath('/audit-logs')).toBe('logs');
  });

  it('defaults root, login, or unknown paths to overview once authenticated', () => {
    expect(LOGIN_PATH).toBe('/workspace/login');
    expect(tabFromPath('/')).toBe('overview');
    expect(tabFromPath('/workspace/login')).toBe('overview');
    expect(tabFromPath('')).toBe('overview');
    expect(tabFromPath('/unknown-route')).toBe('overview');
  });

  it('formats canonical paths for each tab with or without a workspace slug', () => {
    expect(pathForTab('overview')).toBe('/dashboard');
    expect(pathForTab('employees')).toBe('/employees');
    expect(pathForTab('workspaces')).toBe('/workspaces');
    expect(pathForTab('platform')).toBe('/platform');
    expect(pathForTab('logs')).toBe('/logs');

    expect(pathForTab('overview', 'macquires')).toBe('/macquires/dashboard');
    expect(pathForTab('attendance', 'macquires')).toBe('/macquires/attendance');
    expect(pathForTab('branches', 'Kinctero HQ')).toBe('/kinctero-hq/branches');
    expect(pathForTab('platform', 'macquires')).toBe('/platform');
  });

  it('resolves tenant-prefixed paths to the right admin tab', () => {
    expect(tabFromPath('/macquires/dashboard')).toBe('overview');
    expect(tabFromPath('/macquires/attendance')).toBe('attendance');
    expect(tabFromPath('/kinctero/branches')).toBe('branches');
    expect(tabFromPath('/kinctero/leaves')).toBe('leaves');
    expect(tabFromPath('/macquires/audit-logs')).toBe('logs');
    expect(tabFromPath('/macquires')).toBe('overview');
  });
});
