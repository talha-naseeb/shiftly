import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { PerformanceGoalLevel, UserRole } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { parseListQueryOptions } from '../../common/utils/pagination.util';
import { PerformanceService } from './performance.service';
import {
  AdvancePerformanceCycleDto,
  CalibrateEvaluationDto,
  CreatePerformanceCycleDto,
  CreatePerformanceGoalDto,
  RequestPerformanceFeedbackDto,
  SubmitManagerEvaluationDto,
  SubmitPerformanceFeedbackDto,
  SubmitSelfEvaluationDto,
  UpdatePerformanceGoalDto,
} from './dto/performance.dto';

/**
 * Phase G — Performance Management API.
 *
 * Route order matters: the literal `goals` / `feedback` segments are declared
 * before the `cycles/:cycleId/...` parameterised routes they could shadow.
 * Role gating is coarse here (@Roles); the fine-grained visibility rules
 * (own rows only, direct reports, release gating, peer 404s) live in
 * PerformanceService where they are unit-tested.
 */
@ApiTags('Performance')
@ApiBearerAuth('JWT-auth')
@Controller('performance')
export class PerformanceController {
  constructor(private readonly performanceService: PerformanceService) {}

  private roleOf(user: AuthenticatedUser): string {
    return (user.workspaceRole ?? user.role) as string;
  }

  // ------------------------------------------------------------- goals ---

  @Post('goals')
  @ApiOperation({ summary: 'Create a goal (company / team / individual)' })
  async createGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePerformanceGoalDto,
  ) {
    return this.performanceService.createGoal(
      user.id,
      this.roleOf(user),
      dto,
      user.workspaceId,
      user.department,
      user.branchId,
    );
  }

  @Get('goals')
  @ApiOperation({
    summary:
      'List goals visible to the caller (HR: workspace; manager: company + own team + reports; employee: company + own team + own)',
  })
  @ApiQuery({ name: 'level', required: false, enum: PerformanceGoalLevel })
  @ApiQuery({ name: 'cycleId', required: false })
  @ApiQuery({ name: 'period', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'offset', required: false })
  async listGoals(
    @CurrentUser() user: AuthenticatedUser,
    @Query('level') level?: PerformanceGoalLevel,
    @Query('cycleId') cycleId?: string,
    @Query('period') period?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.performanceService.listGoals(
      user.id,
      this.roleOf(user),
      user.workspaceId,
      { level, cycleId, period },
      parseListQueryOptions({ limit, offset }),
      user.department,
      user.branchId,
    );
  }

  @Get('goals/:id')
  @ApiOperation({ summary: 'Get one visible goal (404 when not visible)' })
  async getGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.performanceService.getGoal(
      id,
      user.id,
      this.roleOf(user),
      user.workspaceId,
      user.department,
      user.branchId,
    );
  }

  @Patch('goals/:id')
  @ApiOperation({
    summary:
      'Update a goal (managers of the goal: all fields; the owner: progress only)',
  })
  async updateGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdatePerformanceGoalDto,
  ) {
    return this.performanceService.updateGoal(
      id,
      user.id,
      this.roleOf(user),
      dto,
      user.workspaceId,
      user.department,
      user.branchId,
    );
  }

  @Delete('goals/:id')
  @ApiOperation({ summary: 'Delete a goal (HR, its creator, or its manager)' })
  async deleteGoal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.performanceService.deleteGoal(
      id,
      user.id,
      this.roleOf(user),
      user.workspaceId,
      user.department,
      user.branchId,
    );
  }

  // ---------------------------------------------------------- feedback ---

  @Get('feedback/my-requests')
  @ApiOperation({
    summary: 'Feedback requests assigned to me as a reviewer',
  })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'offset', required: false })
  async listMyFeedbackRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.performanceService.listMyFeedbackRequests(
      user.id,
      user.workspaceId,
      parseListQueryOptions({ limit, offset }),
    );
  }

  @Put('feedback/:id/submit')
  @ApiOperation({ summary: 'Submit my assigned 360 feedback (reviewer only)' })
  async submitFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SubmitPerformanceFeedbackDto,
  ) {
    return this.performanceService.submitFeedback(
      id,
      user.id,
      dto,
      user.workspaceId,
    );
  }

  // ------------------------------------------------------------ cycles ---

  @Post('cycles')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create a review cycle (HR Admin) — starts DRAFT' })
  async createCycle(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePerformanceCycleDto,
  ) {
    return this.performanceService.createCycle(user.id, dto, user.workspaceId);
  }

  @Get('cycles')
  @ApiOperation({ summary: 'List review cycles in the workspace' })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'offset', required: false })
  async listCycles(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.performanceService.listCycles(
      user.workspaceId,
      parseListQueryOptions({ limit, offset }),
    );
  }

  @Get('cycles/:id')
  @ApiOperation({ summary: 'Get one review cycle' })
  async getCycle(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.performanceService.getCycle(id, user.workspaceId);
  }

  @Post('cycles/:id/advance')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Advance a cycle one stage (HR Admin): DRAFT -> SELF_REVIEW -> MANAGER_REVIEW -> CALIBRATION -> RELEASED -> CLOSED',
  })
  async advanceCycle(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AdvancePerformanceCycleDto,
  ) {
    return this.performanceService.advanceCycle(
      user.id,
      this.roleOf(user),
      id,
      dto,
      user.workspaceId,
    );
  }

  // ------------------------------------------------------- evaluations ---

  @Get('cycles/:id/evaluations')
  @ApiOperation({
    summary:
      'List evaluations in a cycle, shaped per viewer (employee: own row only, results hidden until RELEASED)',
  })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'offset', required: false })
  async listEvaluations(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.performanceService.listEvaluations(
      id,
      user.id,
      this.roleOf(user),
      user.workspaceId,
      parseListQueryOptions({ limit, offset }),
    );
  }

  @Get('cycles/:id/evaluations/:userId')
  @ApiOperation({
    summary:
      'Get one evaluation (own, a direct report’s, or HR; peers get 404)',
  })
  async getEvaluation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.performanceService.getEvaluation(
      id,
      userId,
      user.id,
      this.roleOf(user),
      user.workspaceId,
    );
  }

  @Put('cycles/:id/evaluations/self')
  @ApiOperation({ summary: 'Submit/update my self-evaluation (SELF_REVIEW stage)' })
  async submitSelfEvaluation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SubmitSelfEvaluationDto,
  ) {
    return this.performanceService.submitSelfEvaluation(
      id,
      user.id,
      dto,
      user.workspaceId,
    );
  }

  @Put('cycles/:id/evaluations/:userId/manager')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Submit/update a manager evaluation for a direct report (MANAGER_REVIEW stage)',
  })
  async submitManagerEvaluation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: SubmitManagerEvaluationDto,
  ) {
    return this.performanceService.submitManagerEvaluation(
      id,
      userId,
      user.id,
      this.roleOf(user),
      dto,
      user.workspaceId,
    );
  }

  @Patch('cycles/:id/evaluations/:userId/calibrate')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Calibrate the final rating for an employee (HR Admin, CALIBRATION stage, audit-logged)',
  })
  async calibrateEvaluation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: CalibrateEvaluationDto,
  ) {
    return this.performanceService.calibrateEvaluation(
      id,
      userId,
      user.id,
      this.roleOf(user),
      dto,
      user.workspaceId,
    );
  }

  // ------------------------------------------------- feedback (per cycle) ---

  @Post('cycles/:id/feedback-requests')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Request 360 feedback about an employee from a peer (manager of the subject, or HR)',
  })
  async requestFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: RequestPerformanceFeedbackDto,
  ) {
    return this.performanceService.requestFeedback(
      id,
      user.id,
      this.roleOf(user),
      dto,
      user.workspaceId,
    );
  }

  @Get('cycles/:id/feedback')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Feedback submitted in a cycle (HR: all; manager: own reports only). Employees and peers never see this list.',
  })
  @ApiQuery({ name: 'subjectUserId', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'offset', required: false })
  async listCycleFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('subjectUserId') subjectUserId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.performanceService.listCycleFeedback(
      id,
      user.id,
      this.roleOf(user),
      user.workspaceId,
      subjectUserId,
      parseListQueryOptions({ limit, offset }),
    );
  }
}
