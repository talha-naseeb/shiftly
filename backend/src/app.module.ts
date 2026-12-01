import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import configuration from './config/configuration';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { LeavesModule } from './modules/leaves/leaves.module';
import { EmployeesModule } from './modules/employees/employees.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { DirectoryModule } from './modules/directory/directory.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { ClaimsModule } from './modules/claims/claims.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';
import { CopilotModule } from './modules/copilot/copilot.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { QueueModule } from './modules/queue/queue.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PasswordChangeGuard } from './common/guards/password-change.guard';
import { CommonModule } from './common/common.module';
import { AppController } from './app.controller';
import { HttpLoggerMiddleware } from './common/middleware/http-logger.middleware';
import { createThrottlerStorage } from './common/throttler/redis-throttler.storage';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      envFilePath: ['.env.local', '../.env.local', '../.env', '.env'],
      load: [configuration],
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
      skipIf: () => process.env.THROTTLE_DISABLED === 'true',
      // Phase E (WS6): Redis-backed counters when REDIS_URL is set
      // (shared across instances); undefined → the default in-process
      // storage, so local dev/tests need no Redis. The storage itself
      // falls back to in-process counters if Redis errors at runtime.
      storage: createThrottlerStorage(),
    }),
    DatabaseModule,
    CommonModule,
    QueueModule,
    AuthModule,
    BranchesModule,
    AttendanceModule,
    LeavesModule,
    EmployeesModule,
    PayrollModule,
    DirectoryModule,
    AuditLogsModule,
    NotificationsModule,
    IntegrationsModule,
    ClaimsModule,
    DocumentsModule,
    WorkspacesModule,
    CopilotModule,
    PerformanceModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PasswordChangeGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(HttpLoggerMiddleware).exclude('api/docs(.*)').forRoutes('*');
  }
}
