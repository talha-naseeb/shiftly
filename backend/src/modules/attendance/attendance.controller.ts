import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Param,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AttendanceService } from './attendance.service';
import { parseListQueryOptions } from '../../common/utils/pagination.util';
import {
  PunchAttendanceDto,
  SyncOfflinePunchesDto,
  EnrollDeviceDto,
  RevokeDeviceDto,
} from './dto/attendance.dto';
import {
  CreateRemoteRequestDto,
  DecideRemoteRequestDto,
} from './dto/remote-request.dto';
import { ReviewExceptionDto } from './dto/exception-review.dto';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';

class CreateShiftDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  startTime?: string;

  @IsOptional()
  @Matches(/^\d{2}:\d{2}$/)
  endTime?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(180)
  graceMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  overtimeThresholdMinutes?: number;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

class AssignShiftDto {
  @IsString()
  @MinLength(1)
  userId!: string;

  @IsString()
  @MinLength(1)
  shiftId!: string;

  @IsOptional()
  @IsString()
  effectiveFrom?: string;
}

@ApiTags('Attendance & Anti-Spoofing')
@Controller('attendance')
@ApiBearerAuth()
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('punch')
  @ApiOperation({
    summary: 'Submit attendance punch (CHECK_IN, CHECK_OUT, BREAK_START, BREAK_END, RELOCATION)',
  })
  @ApiResponse({ status: 201, description: 'Punch verified and recorded' })
  @ApiResponse({ status: 400, description: 'Geofence, Accuracy, or NTP drift violation' })
  @ApiResponse({ status: 403, description: 'Mock location or Root/Jailbreak violation' })
  async punch(
    @CurrentUser() user: AuthenticatedUser,
    @Body() punchDto: PunchAttendanceDto,
  ) {
    return this.attendanceService.punch(user.id, punchDto, user.workspaceId);
  }

  @Get('today')
  @ApiOperation({ summary: "Get current employee's workday container, active break, and timers" })
  async getToday(@CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.getToday(user.id);
  }

  // --- Remote Work Requests ---

  @Post('remote-requests')
  @ApiOperation({ summary: 'Submit a per-day remote work request for manager approval' })
  async createRemoteRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateRemoteRequestDto,
  ) {
    return this.attendanceService.createRemoteRequest(user.id, dto);
  }

  @Get('remote-requests/mine')
  @ApiOperation({ summary: 'Get current employee own remote work requests' })
  async getMyRemoteRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.getMyRemoteRequests(user.id);
  }

  @Get('remote-requests/pending')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Get pending remote work requests (Managers see direct reports; HR sees all)' })
  async getPendingRemoteRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.getPendingRemoteRequests(user.id, user.workspaceRole ?? user.role, user.workspaceId);
  }

  @Post('remote-requests/:id/decision')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Approve or reject a remote work request' })
  async decideRemoteRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DecideRemoteRequestDto,
  ) {
    return this.attendanceService.decideRemoteRequest(user.id, user.workspaceRole ?? user.role, id, dto, user.workspaceId);
  }

  // --- Exceptions Review ---

  @Get('exceptions')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'List flagged attendance exceptions for HR review' })
  @ApiQuery({ name: 'status', required: false, enum: ['OPEN', 'ACCEPTED', 'ESCALATED'] })
  @ApiQuery({ name: 'fromDate', required: false, type: String })
  @ApiQuery({ name: 'toDate', required: false, type: String })
  async getExceptions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.attendanceService.getExceptions(status, fromDate, toDate, user.workspaceId);
  }

  @Post('exceptions/:id/review')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Accept or escalate an attendance exception (HR & Super Admin)' })
  async reviewException(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ReviewExceptionDto,
  ) {
    return this.attendanceService.reviewException(user.id, id, dto, user.workspaceId);
  }

  // --- Device Attestation (Phase B) ---

  @Post('devices/register')
  @ApiOperation({
    summary: 'Enrol this device for punch signing. Returns the signing secret once.',
  })
  async registerDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EnrollDeviceDto,
  ) {
    return this.attendanceService.enrollDevice(user.id, user.workspaceId, dto);
  }

  @Get('devices/mine')
  @ApiOperation({ summary: 'List the current employee enrolled devices' })
  async myDevices(@CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.listMyDevices(user.id);
  }

  @Post('devices/revoke')
  @ApiOperation({ summary: 'Revoke a device signing key for the current employee' })
  async revokeDevice(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RevokeDeviceDto,
  ) {
    return this.attendanceService.revokeDevice(user.id, dto);
  }

  // --- Offline & Reporting Endpoints ---

  @Post('offline-sync')
  @ApiOperation({
    summary: 'Replay queued offline punches through the device signature verifier',
  })
  @ApiResponse({ status: 201, description: 'Each queued punch is accepted or rejected individually' })
  async syncOffline(
    @CurrentUser() user: AuthenticatedUser,
    @Body() syncDto: SyncOfflinePunchesDto,
  ) {
    return this.attendanceService.syncOfflinePunches(user.id, user.workspaceId, syncDto);
  }

  @Get('my-history')
  @ApiOperation({ summary: 'Get personal attendance logs' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getMyHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.attendanceService.getMyHistory(
      user.id,
      limit ? Number(limit) : 30,
      offset ? Number(offset) : 0,
    );
  }

  @Get('team')
  @UseGuards(RolesGuard)
  @Roles(UserRole.MANAGER, UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Get direct reports live attendance status (Manager/HR/Admin)' })
  @ApiQuery({ name: 'date', required: false, type: String, example: '2026-10-24' })
  async getTeamAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
  ) {
    return this.attendanceService.getTeamAttendance(user.id, date, user.workspaceId);
  }

  @Get('all')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Company-wide attendance logs (HR & Super Admin only)' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getAllAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: number,
    @Query('offset') offset?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.attendanceService.getAllRecords(
      limit ? Number(limit) : 100,
      user.workspaceId,
      parseListQueryOptions({ offset, from, to }),
    );
  }

  @Get('shifts')
  @ApiOperation({ summary: 'List shifts for the current workspace' })
  async listShifts(@CurrentUser() user: AuthenticatedUser) {
    return this.attendanceService.listShifts(user.workspaceId);
  }

  @Post('shifts')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Create a shift rule' })
  async createShift(
    @Body() body: CreateShiftDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attendanceService.createShift(body, user.workspaceId);
  }

  @Post('shifts/assign')
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Assign a shift to an employee' })
  async assignShift(
    @Body() body: AssignShiftDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attendanceService.assignShift(body, user.workspaceId);
  }
}
