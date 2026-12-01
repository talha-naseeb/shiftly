import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { CopilotService } from './copilot.service';

class AskCopilotDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  question!: string;
}

@ApiTags('Copilot')
@ApiBearerAuth('bearer')
@Controller('copilot')
export class CopilotController {
  constructor(private readonly copilotService: CopilotService) {}

  @Post('ask')
  ask(@Body() dto: AskCopilotDto, @CurrentUser() user: AuthenticatedUser) {
    // Authorize on the caller's role in the ACTIVE workspace, not the global
    // User.role (audit RC-1).
    const effectiveUser: AuthenticatedUser = {
      ...user,
      role: (user.workspaceRole ?? user.role) as AuthenticatedUser['role'],
    };
    return this.copilotService.ask(dto.question, effectiveUser);
  }
}
