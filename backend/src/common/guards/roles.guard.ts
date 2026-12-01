import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, UserRole } from '../decorators/roles.decorator';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser;

    if (!user) {
      throw new ForbiddenException('User authentication context is missing.');
    }

    // Phase A RC-1: tenant endpoints authorize on the membership role of
    // the ACTIVE workspace, not the global User.role. The global role is
    // only used when the session has no workspace context (personal /
    // default context). Platform-wide access is gated separately by
    // PlatformAdminGuard (isPlatformAdmin), not by this guard.
    const actorRole =
      user.workspaceId != null
        ? (user.workspaceRole ?? user.role)
        : user.role;

    if (actorRole === UserRole.SUPER_ADMIN) {
      return true;
    }

    const hasRole = requiredRoles.includes(actorRole);
    if (!hasRole) {
      throw new ForbiddenException(
        `Access denied. Required role: [${requiredRoles.join(', ')}], current role: ${actorRole}`,
      );
    }

    return true;
  }
}
