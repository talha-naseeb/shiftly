import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { getRecentHttpLogs } from '../../common/middleware/http-logger.middleware';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogsQueryDto } from './dto/audit-logs-query.dto';

@ApiTags('Audit Logs')
@Controller('audit-logs')
@ApiBearerAuth()
// Audit-log READS are platform-operator-only (product decision, 2026-12-01):
// a client workspace admin — even OWNER, even with the plan's `audit`
// entitlement — gets 403. Audit WRITING is unaffected: AuditService keeps
// recording events for every workspace exactly as before.
@UseGuards(PlatformAdminGuard)
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'List system & security audit logs (50 per page, capped at 20 pages, fetched on request per page)',
  })
  async listAuditLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AuditLogsQueryDto,
  ) {
    return this.auditLogsService.findPaginated(query, user.workspaceId);
  }

  @Get('http')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'List recent structured HTTP request logs (requestId, method, path, statusCode, durationMs, clientIp)',
  })
  listHttpLogs(
    @Query('limit') limit?: string,
    @Query('minStatus') minStatus?: string,
  ) {
    return {
      items: getRecentHttpLogs(
        limit ? Number(limit) : 50,
        minStatus ? Number(minStatus) : undefined,
      ),
    };
  }
}
