import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { EmployeesService } from './employees.service';
import { EmploymentChangesService } from './employment-changes.service';
import {
  CreateEmployeeDto,
  EmploymentStatusDto,
  UpdateEmployeeDto,
} from './dto/employees.dto';
import { AdminEmployeeQueryDto } from './dto/employee-admin.dto';
import { EmploymentChangeDto } from './dto/employment-change.dto';
import { parseListQueryOptions } from '../../common/utils/pagination.util';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

class AddChecklistTaskDto {
  @IsOptional()
  @IsIn(['ONBOARDING', 'OFFBOARDING'])
  flow?: 'ONBOARDING' | 'OFFBOARDING';

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsIn(['DOCS', 'IT', 'HR', 'FINANCE'])
  category?: 'DOCS' | 'IT' | 'HR' | 'FINANCE';
}

class ToggleChecklistTaskDto {
  @IsIn(['PENDING', 'DONE'])
  status!: 'PENDING' | 'DONE';
}

@ApiTags('Employees')
@Controller('employees')
@ApiBearerAuth()
export class EmployeesController {
  constructor(
    private readonly employeesService: EmployeesService,
    private readonly employmentChanges: EmploymentChangesService,
  ) {}

  /**
   * Services must authorize on the caller's role in the ACTIVE workspace
   * (workspaceRole), not the global User.role (audit RC-1).
   */
  private effectiveUser(user: AuthenticatedUser): AuthenticatedUser {
    return { ...user, role: (user.workspaceRole ?? user.role) as AuthenticatedUser['role'] };
  }

  @Get()
  @ApiOperation({ summary: 'List employees with search and department filtering' })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'department', required: false, type: String })
  @ApiQuery({ name: 'branchId', required: false, type: String })
  async getEmployees(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('department') department?: string,
    @Query('branchId') branchId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.employeesService.findAll(
      {
        search,
        department,
        branchId,
        ...parseListQueryOptions({ limit, offset }),
      },
      user.workspaceId,
    );
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Paginated employee and payroll records for the administration console' })
  async getAdminEmployees(
    @Query() query: AdminEmployeeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.employeesService.findAllForAdmin(query, user.workspaceId);
  }

  // Declared above @Get(':id') so Express does not match "checklist" as an id.
  @Get('checklist')
  @ApiOperation({ summary: 'Get the signed-in employee onboarding/offboarding checklist' })
  async getMyChecklist(@CurrentUser() requester: AuthenticatedUser) {
    return this.employeesService.getChecklist(
      requester.id,
      this.effectiveUser(requester),
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get employee profile by ID' })
  async getEmployeeById(
    @Param('id') id: string,
    @CurrentUser() requester: AuthenticatedUser,
  ) {
    return this.employeesService.findById(id, this.effectiveUser(requester));
  }

  @Get(':id/changes')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'List employment changes for an employee, newest first' })
  async listChanges(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.employmentChanges.list(id, user.workspaceId);
  }

  @Get(':id/pending-approvals')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Count the requests a manager still has pending before deactivation',
  })
  async getPendingApprovals(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.employeesService.pendingApprovals(id, user.workspaceId);
  }

  @Post(':id/changes')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Apply an effective-dated employment change' })
  async applyChange(
    @Param('id') id: string,
    @Body() dto: EmploymentChangeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employmentChanges.apply(id, dto, this.effectiveUser(actor), actor.workspaceId);
  }

  @Post(':id/deactivate')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Deactivate an employee, cancel live leave, and revoke sessions',
  })
  async deactivate(
    @Param('id') id: string,
    @Body() dto: EmploymentStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.deactivate(id, dto.reason, this.effectiveUser(actor), actor.workspaceId);
  }

  @Post(':id/reactivate')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Reactivate a deactivated employee' })
  async reactivate(
    @Param('id') id: string,
    @Body() dto: EmploymentStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.reactivate(id, dto.reason, this.effectiveUser(actor), actor.workspaceId);
  }

  @Post(':id/reset-password')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Reset an employee password to a temporary credential and revoke sessions',
  })
  async resetPassword(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.resetPassword(id, this.effectiveUser(actor), actor.workspaceId);
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Onboard new employee (HR & Super Admin only)' })
  @ApiResponse({ status: 201, description: 'Employee record created' })
  async createEmployee(
    @Body() dto: CreateEmployeeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.create(dto, this.effectiveUser(actor));
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Update editable employee profile fields' })
  async updateEmployee(
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.update(id, dto, this.effectiveUser(actor), actor.workspaceId);
  }

  @Get(':id/checklist')
  @ApiOperation({ summary: 'Get onboarding/offboarding checklist tasks for an employee' })
  async getChecklist(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.getChecklist(id, this.effectiveUser(actor));
  }

  @Post(':id/checklist')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Add an onboarding/offboarding checklist task' })
  async addChecklistTask(
    @Param('id') id: string,
    @Body() body: AddChecklistTaskDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.addChecklistTask(id, body, this.effectiveUser(actor));
  }

  @Patch(':id/checklist/:taskId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Mark a checklist task as PENDING or DONE' })
  async toggleChecklistTask(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Body() body: ToggleChecklistTaskDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.toggleChecklistTask(id, taskId, body.status, this.effectiveUser(actor));
  }
}
