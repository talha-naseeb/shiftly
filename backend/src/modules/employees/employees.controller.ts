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

  @Get()
  @ApiOperation({ summary: 'List employees with search and department filtering' })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'department', required: false, type: String })
  @ApiQuery({ name: 'branchId', required: false, type: String })
  async getEmployees(
    @Query('search') search?: string,
    @Query('department') department?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.employeesService.findAll({ search, department, branchId });
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Paginated employee and payroll records for the administration console' })
  async getAdminEmployees(@Query() query: AdminEmployeeQueryDto) {
    return this.employeesService.findAllForAdmin(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get employee profile by ID' })
  async getEmployeeById(
    @Param('id') id: string,
    @CurrentUser() requester: AuthenticatedUser,
  ) {
    return this.employeesService.findById(id, requester);
  }

  @Get(':id/changes')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'List employment changes for an employee, newest first' })
  async listChanges(@Param('id') id: string) {
    return this.employmentChanges.list(id);
  }

  @Get(':id/pending-approvals')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Count the requests a manager still has pending before deactivation',
  })
  async getPendingApprovals(@Param('id') id: string) {
    return this.employeesService.pendingApprovals(id);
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
    return this.employmentChanges.apply(id, dto, actor);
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
    return this.employeesService.deactivate(id, dto.reason, actor);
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
    return this.employeesService.reactivate(id, dto.reason, actor);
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
    return this.employeesService.resetPassword(id, actor);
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
    return this.employeesService.create(dto, actor);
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
    return this.employeesService.update(id, dto, actor);
  }

  @Get(':id/checklist')
  @ApiOperation({ summary: 'Get onboarding/offboarding checklist tasks for an employee' })
  async getChecklist(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.employeesService.getChecklist(id, actor);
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
    return this.employeesService.addChecklistTask(id, body, actor);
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
    return this.employeesService.toggleChecklistTask(id, taskId, body.status, actor);
  }
}
