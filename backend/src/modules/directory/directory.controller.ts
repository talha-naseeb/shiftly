import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { DirectoryService } from './directory.service';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('Colleague Directory')
@Controller('directory')
@ApiBearerAuth()
export class DirectoryController {
  constructor(private readonly directoryService: DirectoryService) {}

  @Get('whos-off')
  @ApiOperation({ summary: "Get list of team members on approved leave today ('Who's Off Today')" })
  async getWhosOff(@CurrentUser() user: AuthenticatedUser) {
    return this.directoryService.getWhosOffToday(user.workspaceId);
  }

  @Get()
  @ApiOperation({ summary: 'Colleague directory with live presence & reachability status' })
  async getDirectory(@CurrentUser() user: AuthenticatedUser) {
    return this.directoryService.getDirectory(user.workspaceId);
  }
}
