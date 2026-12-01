import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { PlatformAdminGuard } from './platform-admin.guard';

function createMockExecutionContext(
  user: Partial<AuthenticatedUser> | undefined | null,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('PlatformAdminGuard', () => {
  let guard: PlatformAdminGuard;

  beforeEach(() => {
    guard = new PlatformAdminGuard();
  });

  it('returns true when request.user.isPlatformAdmin is true', () => {
    const context = createMockExecutionContext({
      id: 'user-platform-1',
      role: 'SUPER_ADMIN',
      isPlatformAdmin: true,
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws ForbiddenException when request.user.isPlatformAdmin is false (including tenant SUPER_ADMIN)', () => {
    const context = createMockExecutionContext({
      id: 'user-tenant-owner-1',
      role: 'SUPER_ADMIN',
      workspaceRole: 'OWNER',
      isPlatformAdmin: false,
    });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow('Platform operator privileges are required.');
  });

  it('throws ForbiddenException when request.user.isPlatformAdmin is undefined', () => {
    const context = createMockExecutionContext({
      id: 'user-tenant-hr-1',
      role: 'HR_ADMIN',
    });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow('Platform operator privileges are required.');
  });

  it('throws ForbiddenException when request.user is missing (undefined or null)', () => {
    expect(() => guard.canActivate(createMockExecutionContext(undefined))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(createMockExecutionContext(null))).toThrow(ForbiddenException);
  });

  it('throws ForbiddenException when request.user.isPlatformAdmin is a non-boolean truthy value', () => {
    for (const badValue of ['false', 'true', 1, {}]) {
      const context = createMockExecutionContext({
        id: 'user-spoof-1',
        role: 'SUPER_ADMIN',
        workspaceRole: 'OWNER',
        isPlatformAdmin: badValue as unknown as boolean,
      });

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
      expect(() => guard.canActivate(context)).toThrow('Platform operator privileges are required.');
    }
  });
});
