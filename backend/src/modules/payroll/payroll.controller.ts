import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Response } from 'express';
import { IsIn, IsNumber, Min } from 'class-validator';
import { PayrollService } from './payroll.service';
import { parseListQueryOptions } from '../../common/utils/pagination.util';
import { AuditService } from '../../common/services/audit.service';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';

class CalculateEosbDto {
  @IsIn(['SA', 'AE'])
  country!: 'SA' | 'AE';

  @IsIn(['RESIGNATION', 'TERMINATION'])
  terminationType!: 'RESIGNATION' | 'TERMINATION';

  @IsNumber()
  @Min(0)
  basicSalary!: number;

  @IsNumber()
  @Min(0)
  totalMonthlyWage!: number;

  @IsNumber()
  @Min(0)
  yearsOfService!: number;
}

@ApiTags('Payroll & GOSI')
@Controller('payroll')
@ApiBearerAuth()
export class PayrollController {
  constructor(
    private readonly payrollService: PayrollService,
    private readonly audit: AuditService,
  ) {}

  @Get('my-payslip')
  @ApiOperation({ summary: 'Get employee payslip for a period with GOSI & unpaid leave deductions' })
  async getMyPayslip(
    @CurrentUser() user: AuthenticatedUser,
    @Query('month') month?: string,
  ) {
    return this.payrollService.getMyPayslip(user.id, month);
  }

  @Get('my-payslips')
  @ApiOperation({ summary: 'List historical persisted payslips for the authenticated employee' })
  async getMyPayslips(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.payrollService.getMyPayslipsHistory(
      user.id,
      parseListQueryOptions({ limit, offset }),
    );
  }

  @Get('summary')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Company-wide monthly payroll total (HR & Super Admin only)' })
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
  ) {
    return this.payrollService.getCompanyPayrollSummary(period, user.workspaceId);
  }

  @Get('runs')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'List all payroll runs (HR & Super Admin only)' })
  async listRuns(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.payrollService.listPayrollRuns(
      user.workspaceId,
      parseListQueryOptions({ limit, offset }),
    );
  }

  @Get('runs/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Get payroll run details and payslips by ID' })
  async getRun(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.payrollService.getPayrollRunById(id, user.workspaceId);
  }

  @Post('runs')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Prepare or re-prepare a period payroll run (PREPARED)' })
  async prepareRun(
    @Body() body: { period?: string; notes?: string },
    @CurrentUser() actor?: AuthenticatedUser,
  ) {
    return this.payrollService.preparePayrollRun(
      body?.period,
      actor?.id,
      body?.notes,
      actor?.workspaceId,
    );
  }

  @Post('runs/:id/review')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Mark a prepared payroll run as REVIEWED' })
  async reviewRun(
    @Param('id') id: string,
    @CurrentUser() actor?: AuthenticatedUser,
  ) {
    return this.payrollService.reviewPayrollRun(id, actor?.id, actor?.workspaceId);
  }

  @Post('runs/:id/lock')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Lock a reviewed payroll run (LOCKED & immutable)' })
  async lockRun(
    @Param('id') id: string,
    @CurrentUser() actor?: AuthenticatedUser,
  ) {
    return this.payrollService.lockPayrollRun(id, actor?.id, actor?.workspaceId);
  }

  @Post('adjustments')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Record a payroll adjustment or overtime for an unlocked period' })
  async createAdjustment(
    @Body()
    body: {
      userId: string;
      period?: string;
      amountSar?: number;
      overtimeHours?: number;
      reason: string;
    },
    @CurrentUser() actor?: AuthenticatedUser,
  ) {
    return this.payrollService.addAdjustment(body, actor?.id, actor?.workspaceId);
  }

  @Get('wps-export')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Download validated Saudi Mudad Wage Protection System (WPS) CSV file' })
  async exportWps(
    @Res() res: Response,
    @CurrentUser() actor?: AuthenticatedUser,
    @Query('month') month?: string,
  ) {
    const csvContent = await this.payrollService.generateMudadWpsFile(
      month,
      actor?.id,
      actor?.workspaceId,
    );
    await this.audit.record({
      actorUserId: actor?.id ?? null,
      action: 'PAYROLL_WPS_EXPORTED',
      resource: 'Payroll',
      details: { month: month || 'current' },
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="macqhr_wps_${month || 'current'}.csv"`,
    );
    res.send(csvContent);
  }

  @Post('eosb/calculate')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Calculate KSA or UAE End-of-Service Benefit (EOSB)' })
  calculateEosb(@Body() body: CalculateEosbDto) {
    return this.payrollService.calculateEosbFromInput(body);
  }

  @Get('eosb/:userId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Estimate KSA or UAE EOSB for an employee' })
  getEmployeeEosb(
    @Param('userId') userId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('country') country?: 'SA' | 'AE',
    @Query('terminationType') terminationType?: 'RESIGNATION' | 'TERMINATION',
    @Query('years') years?: string,
  ) {
    return this.payrollService.calculateEosbForEmployee(
      userId,
      country === 'AE' ? 'AE' : 'SA',
      terminationType === 'RESIGNATION' ? 'RESIGNATION' : 'TERMINATION',
      years !== undefined ? Number(years) : undefined,
      user.workspaceId,
    );
  }

  @Get('runs/:id/anomalies')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Audit a payroll run for pay variance, missing punches, and compliance flags' })
  auditRunAnomalies(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.payrollService.auditRunAnomalies(id, user.workspaceId);
  }
}
