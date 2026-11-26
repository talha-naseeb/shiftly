import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

/**
 * Restricts platform control-plane routes to Shiftly operators (User.isPlatformAdmin),
 * keeping tenant workspace OWNER / SUPER_ADMIN accounts isolated to their own company.
 */
@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;

    if (user?.isPlatformAdmin !== true) {
      throw new ForbiddenException('Platform operator privileges are required.');
    }

    return true;
  }
}
