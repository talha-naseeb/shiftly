import { Controller, Get, Req, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './database/prisma.service';

@ApiTags('Health & Discovery')
@Controller()
export class AppController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'API Root Health & System Discovery' })
  @ApiResponse({ status: 200, description: 'Shiftly / MacqHR Backend is operational.' })
  async getRoot(@Req() req: Request) {
    return this.buildHealthPayload(req);
  }

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'Deep dependency health check (Database & Runtime)' })
  @ApiResponse({ status: 200, description: 'All dependencies healthy.' })
  async getHealth(@Req() req: Request) {
    return this.buildHealthPayload(req);
  }

  /**
   * Phase E (WS5): liveness probe — the process is up and serving. No
   * dependency checks, so an orchestrator never restarts a healthy
   * process over a transient database blip.
   */
  @Public()
  @Get('health/live')
  @ApiOperation({ summary: 'Liveness probe (process only, no dependencies)' })
  @ApiResponse({ status: 200, description: 'Process is alive.' })
  getLiveness() {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Phase E (WS5): readiness probe — the process can serve traffic,
   * which today means the database answers. Returns 503 when not ready
   * so load balancers drain the instance without restarting it.
   */
  @Public()
  @Get('health/ready')
  @ApiOperation({ summary: 'Readiness probe (database reachability)' })
  @ApiResponse({ status: 200, description: 'Ready to serve traffic.' })
  @ApiResponse({ status: 503, description: 'Not ready — a dependency is down.' })
  async getReadiness() {
    let dbStatus: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'down';
    }
    const payload = {
      status: dbStatus === 'up' ? 'ready' : 'not_ready',
      dependencies: { database: dbStatus },
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    if (dbStatus !== 'up') {
      throw new ServiceUnavailableException(payload);
    }
    return payload;
  }

  private async buildHealthPayload(req: Request) {
    let dbStatus: 'up' | 'down' = 'up';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'down';
    }

    const payload = {
      status: dbStatus === 'up' ? 'ok' : 'degraded',
      service: 'Shiftly / MacqHR Enterprise API',
      version: '1.0.0',
      requestId: (req as any).requestId || req.headers['x-request-id'] || null,
      uptimeSeconds: Math.floor(process.uptime()),
      dependencies: {
        database: dbStatus,
      },
      timestamp: new Date().toISOString(),
      docs: '/api/docs',
    };

    if (dbStatus !== 'up') {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
