import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import { SessionService } from './session.service';
import { mapMembershipRoleToUserRole } from '../workspaces/entitlements';

export interface JwtPayload {
  sub: string;
  employeeId: string;
  email: string;
  role: string;
  branchId?: string | null;
  name: string;
  canAccessWebAdmin?: boolean;
  isPlatformAdmin?: boolean;
  sid?: string;
  workspaceId?: string | null;
  membershipId?: string | null;
  workspaceRole?: string | null;
  sv?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
    private sessionService: SessionService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('jwt.secret'),
    });
  }

  async validate(payload: JwtPayload) {
    if (!payload.sub || !payload.email || !payload.sid) {
      throw new UnauthorizedException('Invalid JWT payload claims.');
    }

    const session = await this.sessionService.findActive(payload.sid);
    if (!session || session.userId !== payload.sub) {
      throw new UnauthorizedException('Your session has ended. Sign in again.');
    }

    // Re-hydrate security-sensitive claims so role removal and deactivation
    // take effect immediately instead of waiting for a previously issued JWT.
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        employeeId: true,
        email: true,
        role: true,
        branchId: true,
        firstName: true,
        lastName: true,
        canAccessWebAdmin: true,
        isPlatformAdmin: true,
        isActive: true,
        mustChangePassword: true,
      },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Your account is inactive or no longer exists.');
    }

    let workspaceId: string | null = payload.workspaceId ?? null;
    let membershipId: string | null = payload.membershipId ?? null;
    let workspaceRole: string | null = payload.workspaceRole ?? null;

    if (membershipId) {
      const membership = await this.prisma.membership.findUnique({
        where: { id: membershipId },
        select: {
          id: true,
          workspaceId: true,
          userId: true,
          role: true,
          status: true,
          sessionVersion: true,
          workspace: { select: { status: true } },
        },
      });
      if (
        !membership ||
        membership.userId !== user.id ||
        (workspaceId && membership.workspaceId !== workspaceId) ||
        membership.status !== 'ACTIVE' ||
        membership.workspace.status !== 'ACTIVE' ||
        (typeof payload.sv === 'number' && membership.sessionVersion !== payload.sv)
      ) {
        throw new UnauthorizedException('Your workspace membership session is no longer valid. Sign in again.');
      }
      workspaceId = membership.workspaceId;
      // Normalize the membership role to the UserRole vocabulary guards and
      // services compare against (MembershipRole.OWNER == tenant SUPER_ADMIN).
      workspaceRole = mapMembershipRoleToUserRole(membership.role);
    }

    return {
      id: user.id,
      employeeId: user.employeeId,
      email: user.email,
      role: user.role,
      // Tenant authorization must use the membership role of the ACTIVE
      // workspace, not the global User.role (Phase A RC-1). Global role is
      // only the fallback when there is no workspace context.
      effectiveRole: workspaceRole ?? user.role,
      branchId: user.branchId,
      name: `${user.firstName} ${user.lastName}`,
      canAccessWebAdmin: user.canAccessWebAdmin,
      isPlatformAdmin: user.isPlatformAdmin,
      sessionId: session.id,
      mustChangePassword: user.mustChangePassword,
      workspaceId,
      membershipId,
      workspaceRole,
    };
  }
}
