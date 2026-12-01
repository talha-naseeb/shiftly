import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PerformanceCycleStatus,
  PerformanceGoalLevel,
  PerformanceGoalStatus,
} from '@prisma/client';

export class CreatePerformanceCycleDto {
  @ApiProperty({ example: 'FY2026 Annual Review' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  @IsISO8601()
  periodStart!: string;

  @ApiProperty({ example: '2026-12-31T00:00:00.000Z' })
  @IsISO8601()
  periodEnd!: string;
}

export class AdvancePerformanceCycleDto {
  @ApiProperty({
    enum: PerformanceCycleStatus,
    example: PerformanceCycleStatus.SELF_REVIEW,
    description:
      'The stage to move to. Must be exactly the next stage in DRAFT -> SELF_REVIEW -> MANAGER_REVIEW -> CALIBRATION -> RELEASED -> CLOSED.',
  })
  @IsEnum(PerformanceCycleStatus)
  toStatus!: PerformanceCycleStatus;
}

export class CreatePerformanceGoalDto {
  @ApiProperty({ enum: PerformanceGoalLevel, example: PerformanceGoalLevel.INDIVIDUAL })
  @IsEnum(PerformanceGoalLevel)
  level!: PerformanceGoalLevel;

  @ApiProperty({ example: 'Ship the tenant-isolation release' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ example: 'Zero cross-tenant findings in the Phase A probe suite' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    example: '100% of probe endpoints return 404 cross-tenant',
    description: 'Measurable target, in words',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  target?: string;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  targetValue?: number;

  @ApiPropertyOptional({ example: 40, description: 'Current progress toward targetValue' })
  @IsOptional()
  @IsNumber()
  currentValue?: number;

  @ApiPropertyOptional({ example: '%' })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  unit?: string;

  @ApiPropertyOptional({ example: 25, description: 'Weight of this goal within its level (percent)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  weight?: number;

  @ApiProperty({ example: '2026-Q1', description: 'Goal period label' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  period!: string;

  @ApiPropertyOptional({ description: 'Optional review cycle this goal belongs to' })
  @IsOptional()
  @IsString()
  cycleId?: string;

  @ApiPropertyOptional({ description: 'Required for INDIVIDUAL goals: the owning employee' })
  @IsOptional()
  @IsString()
  ownerUserId?: string;

  @ApiPropertyOptional({ description: 'For TEAM goals: the branch the goal belongs to' })
  @IsOptional()
  @IsString()
  branchId?: string;

  @ApiPropertyOptional({ example: 'Engineering', description: 'For TEAM goals: the department/team name' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  department?: string;

  @ApiPropertyOptional({ description: 'Parent goal this goal rolls up to (company -> team -> individual)' })
  @IsOptional()
  @IsString()
  parentId?: string;
}

export class UpdatePerformanceGoalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  target?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  targetValue?: number;

  @ApiPropertyOptional({ description: 'Progress update toward targetValue' })
  @IsOptional()
  @IsNumber()
  currentValue?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(24)
  unit?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  weight?: number;

  @ApiPropertyOptional({ enum: PerformanceGoalStatus })
  @IsOptional()
  @IsEnum(PerformanceGoalStatus)
  status?: PerformanceGoalStatus;
}

export class SubmitSelfEvaluationDto {
  @ApiProperty({ example: 4, description: 'Self rating, 1 (lowest) to 5 (highest)' })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({ example: 'Delivered the isolation release a week early' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  comments?: string;
}

export class SubmitManagerEvaluationDto {
  @ApiProperty({ example: 4, description: 'Manager rating, 1 (lowest) to 5 (highest)' })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({ example: 'Strong delivery; ready for a wider scope' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  comments?: string;
}

export class CalibrateEvaluationDto {
  @ApiProperty({ example: 5, description: 'Calibrated final rating, 1 (lowest) to 5 (highest)' })
  @IsInt()
  @Min(1)
  @Max(5)
  finalRating!: number;

  @ApiPropertyOptional({ example: 'Calibration panel: consistent with peer group at this level' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  finalComments?: string;
}

export class RequestPerformanceFeedbackDto {
  @ApiProperty({ description: 'Employee the feedback is about' })
  @IsString()
  @IsNotEmpty()
  subjectUserId!: string;

  @ApiProperty({ description: 'Peer asked to give the feedback' })
  @IsString()
  @IsNotEmpty()
  reviewerUserId!: string;
}

export class SubmitPerformanceFeedbackDto {
  @ApiProperty({ example: 4, description: 'Peer rating, 1 (lowest) to 5 (highest)' })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({ example: 'Great collaborator on the release' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  comments?: string;
}
