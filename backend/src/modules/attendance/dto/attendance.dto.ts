import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum PunchType {
  CHECK_IN = 'CHECK_IN',
  CHECK_OUT = 'CHECK_OUT',
  BREAK_START = 'BREAK_START',
  BREAK_END = 'BREAK_END',
  RELOCATION = 'RELOCATION',
}

export class PunchAttendanceDto {
  @ApiProperty({ enum: PunchType, example: PunchType.CHECK_IN })
  @IsEnum(PunchType)
  @IsNotEmpty()
  type: PunchType;

  @ApiProperty({ example: 24.7136, description: 'GPS Latitude' })
  @IsNumber()
  @IsNotEmpty()
  latitude: number;

  @ApiProperty({ example: 46.6753, description: 'GPS Longitude' })
  @IsNumber()
  @IsNotEmpty()
  longitude: number;

  @ApiProperty({ example: 12.5, description: 'GPS Accuracy radius in meters' })
  @IsNumber()
  @IsNotEmpty()
  accuracyMeters: number;

  @ApiPropertyOptional({
    example: false,
    description: 'Client-reported mock-location signal. Treated as a signal, never as proof.',
  })
  @IsBoolean()
  @IsOptional()
  isMockLocation?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Client-reported root/jailbreak signal. Treated as a signal, never as proof.',
  })
  @IsBoolean()
  @IsOptional()
  isDeviceRooted?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Client-reported biometric signal. Treated as a signal, never as proof.',
  })
  @IsBoolean()
  @IsOptional()
  biometricVerified?: boolean;

  @ApiPropertyOptional({ example: 'dev_9f2c1a7b44e0c1d2', description: 'Phase B enrolled device id' })
  @IsString()
  @IsOptional()
  deviceId?: string;

  @ApiPropertyOptional({
    example: '6b1a…',
    description: 'HMAC-SHA256 of the canonical punch payload, signed with the device enrolment secret',
  })
  @IsString()
  @IsOptional()
  punchSignature?: string;

  @ApiProperty({ example: '2026-10-24T08:00:00.000Z', description: 'Device local timestamp in ISO format' })
  @IsISO8601()
  @IsNotEmpty()
  clientTimestamp: string;

  @ApiProperty({ example: 'branch-ruh-hq-01', description: 'Assigned or target branch ID' })
  @IsString()
  @IsNotEmpty()
  branchId: string;

  @ApiPropertyOptional({ example: 'A4:83:E7:2F:91:C0' })
  @IsString()
  @IsOptional()
  wifiBssid?: string;

  @ApiPropertyOptional({ example: true, description: 'Whether a registered BLE beacon was detected' })
  @IsBoolean()
  @IsOptional()
  bleBeaconDetected?: boolean;

  @ApiPropertyOptional({ enum: ['OFFICE', 'REMOTE'], default: 'OFFICE' })
  @IsEnum(['OFFICE', 'REMOTE'])
  @IsOptional()
  workMode?: 'OFFICE' | 'REMOTE';

  @ApiPropertyOptional({ example: 'Clocked in on time' })
  @IsString()
  @IsOptional()
  notes?: string;

  @ApiPropertyOptional({ example: '3fa85f64-5717-4562-b3fc-2c963f66afa6' })
  @IsString()
  @IsOptional()
  clientEventId?: string;

  @ApiPropertyOptional({ example: 'CONNECTIVITY' })
  @IsString()
  @IsOptional()
  reasonCode?: string;
}

export class OfflinePunchItemDto {
  @ApiProperty({ example: 'queue-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  queueId: string;

  @ApiProperty({ enum: PunchType, example: PunchType.CHECK_IN })
  @IsEnum(PunchType)
  @IsNotEmpty()
  type: PunchType;

  @ApiProperty({ example: 24.7136 })
  @IsNumber()
  @IsNotEmpty()
  latitude: number;

  @ApiProperty({ example: 46.6753 })
  @IsNumber()
  @IsNotEmpty()
  longitude: number;

  @ApiProperty({ example: 15 })
  @IsNumber()
  @IsNotEmpty()
  accuracyMeters: number;

  @ApiProperty({ example: '2026-10-24T08:02:15.000Z' })
  @IsISO8601()
  @IsNotEmpty()
  clientTimestamp: string;

  @ApiPropertyOptional({
    example: '811c9dc5',
    description: 'Legacy client checksum. Ignored by the Phase B verifier.',
  })
  @IsString()
  @IsOptional()
  signature?: string;

  @ApiPropertyOptional({ example: 'dev_9f2c1a7b44e0c1d2' })
  @IsString()
  @IsOptional()
  deviceId?: string;

  @ApiPropertyOptional({ example: '6b1a…', description: 'HMAC-SHA256 over the queued punch payload' })
  @IsString()
  @IsOptional()
  punchSignature?: string;

  @ApiPropertyOptional({ example: '3fa85f64-5717-4562-b3fc-2c963f66afa6', description: 'Replay guard' })
  @IsString()
  @IsOptional()
  clientEventId?: string;

  @ApiPropertyOptional({ example: false, description: 'Client-reported mock-location signal' })
  @IsBoolean()
  @IsOptional()
  isMockLocation?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Client-reported root/jailbreak signal' })
  @IsBoolean()
  @IsOptional()
  isDeviceRooted?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Client-reported biometric signal' })
  @IsBoolean()
  @IsOptional()
  biometricVerified?: boolean;

  @ApiPropertyOptional({ enum: ['OFFICE', 'REMOTE'], default: 'OFFICE' })
  @IsEnum(['OFFICE', 'REMOTE'])
  @IsOptional()
  workMode?: 'OFFICE' | 'REMOTE';

  @ApiProperty({ example: 'branch-ruh-hq-01' })
  @IsString()
  @IsNotEmpty()
  branchId: string;
}

export class SyncOfflinePunchesDto {
  @ApiProperty({ type: [OfflinePunchItemDto] })
  @ValidateNested({ each: true })
  @Type(() => OfflinePunchItemDto)
  punches: OfflinePunchItemDto[];
}

export class EnrollDeviceDto {
  @ApiProperty({ enum: ['IOS', 'ANDROID', 'WEB'], example: 'IOS' })
  @IsIn(['IOS', 'ANDROID', 'WEB'])
  @IsNotEmpty()
  platform: 'IOS' | 'ANDROID' | 'WEB';

  @ApiPropertyOptional({
    example: 'dev_9f2c1a7b44e0c1d2',
    description: 'Existing device id to re-enrol (rotates its secret). Omit to enrol a new device.',
  })
  @IsString()
  @IsOptional()
  @MaxLength(64)
  deviceId?: string;
}

export class RevokeDeviceDto {
  @ApiProperty({ example: 'dev_9f2c1a7b44e0c1d2' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  deviceId: string;
}
