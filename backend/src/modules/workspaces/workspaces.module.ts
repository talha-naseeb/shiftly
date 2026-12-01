import { forwardRef, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformWorkspacesController } from './platform-workspaces.controller';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
import { WorkspaceLifecycleService } from './workspace-lifecycle.service';
import { WorkspaceMembersService } from './workspace-members.service';
import { WorkspaceInvitesService } from './workspace-invites.service';
import { WorkspaceSsoService } from './workspace-sso.service';
import { PlatformWorkspacesService } from './platform-workspaces.service';

@Module({
  imports: [forwardRef(() => AuthModule)],
  controllers: [WorkspacesController, PlatformWorkspacesController],
  providers: [
    WorkspacesService,
    WorkspaceLifecycleService,
    WorkspaceMembersService,
    WorkspaceInvitesService,
    WorkspaceSsoService,
    PlatformWorkspacesService,
  ],
  exports: [WorkspacesService],
})
export class WorkspacesModule {}
