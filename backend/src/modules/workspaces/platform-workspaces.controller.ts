import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { WorkspaceStatus } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { PlatformCreateWorkspaceDto, PlatformUpdateWorkspaceDto } from './dto/workspaces.dto';
import { WorkspacesService } from './workspaces.service';

@ApiTags('Platform Super Admin')
@ApiBearerAuth()
@UseGuards(PlatformAdminGuard)
@Controller('platform/workspaces')
export class PlatformWorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Post()
  @ApiOperation({
    summary:
      'Onboard a client business: create the workspace and the client admin OWNER account (operator gets no membership)',
  })
  createClientWorkspace(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlatformCreateWorkspaceDto,
  ) {
    return this.workspacesService.createClientWorkspace(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List all client workspaces for the Shiftly platform operator' })
  listAll(
    @Query('search') search?: string,
    @Query('status') status?: WorkspaceStatus,
  ) {
    return this.workspacesService.listPlatformWorkspaces(search, status);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a workspace plan, seat cap, or active/suspended status' })
  updateWorkspace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') workspaceId: string,
    @Body() dto: PlatformUpdateWorkspaceDto,
  ) {
    return this.workspacesService.updatePlatformWorkspace(
      workspaceId,
      user.id,
      dto,
      user.workspaceId,
    );
  }
}
