import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ErrorTrackingService } from '../services/error-tracking.service';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  /**
   * Phase E (WS5): the tracker is optional so the filter keeps working
   * constructed bare (as in older tests); configure-app injects the
   * real ErrorTrackingService, which itself is a no-op without a DSN.
   */
  constructor(private readonly errorTracking?: ErrorTrackingService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Prisma reports an unreachable database as a plain Error, not an
    // HttpException. Surface that as a clean 503 with a friendly message.
    // Raw internal messages (Prisma invocation text, local file paths, DB
    // hostnames) must never be sent to clients; they are logged below.
    const isDatabaseUnreachable =
      exception instanceof Error &&
      (exception.name === 'PrismaClientInitializationError' ||
        exception.message.includes("Can't reach database server"));

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : isDatabaseUnreachable
          ? HttpStatus.SERVICE_UNAVAILABLE
          : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    let message: string | string[] = 'Internal server error';
    let error = 'Internal Server Error';
    let code: string | undefined;
    let errors: unknown[] | undefined;

    if (isDatabaseUnreachable && !(exception instanceof HttpException)) {
      message =
        'The service is temporarily unavailable. Please try again in a moment.';
      error = 'Service Unavailable';
      code = 'DATABASE_UNAVAILABLE';
    } else if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
    } else if (exceptionResponse && typeof exceptionResponse === 'object') {
      const resp = exceptionResponse as Record<string, any>;
      message = resp.message || message;
      error = resp.error || error;
      if (typeof resp.code === 'string') {
        code = resp.code;
      }
      if (Array.isArray(resp.errors)) {
        errors = resp.errors;
      }
    }
    // Non-HTTP exceptions keep the generic message above; the raw error is
    // still written to the server log by the status >= 500 branch below.

    if (status >= 500) {
      this.logger.error(
        `[${request.method}] ${request.url} - Status ${status} - Error: ${JSON.stringify(message)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
      this.errorTracking?.captureException(exception, {
        requestId: (request as any).requestId ?? null,
        method: request.method,
        path: request.url,
        statusCode: status,
        userId: (request as any).user?.id ?? null,
      });
    } else {
      this.logger.warn(
        `[${request.method}] ${request.url} - Status ${status} - Message: ${JSON.stringify(message)}`,
      );
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      error,
      message,
      ...(code ? { code } : {}),
      ...(errors ? { errors } : {}),
    });
  }
}
