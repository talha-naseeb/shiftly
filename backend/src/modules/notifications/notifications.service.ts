import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { DevicePlatform, IntegrationOutboxEvent, IntegrationProvider, NotificationType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { randomUUID } from 'crypto';
import { OutboxDeliveryHandler, OutboxHandlerRegistry } from '../queue/outbox-handler';
import { OutboxQueueService } from '../queue/outbox-queue.service';
import {
  CreateNotificationDto,
  HrDocumentRequestDto,
  MissingAttendanceReminderDto,
  NotificationQueryDto,
  RegisterDeviceTokenDto,
} from './dto/notifications.dto';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue?: OutboxQueueService,
  ) {}

  /**
   * Creates a durable persisted notification for a recipient user and queues the
   * push delivery. The Notification row is the source of truth (the in-app centre
   * reads it), so an unreachable push provider can never lose the message: the
   * outbox row retries and dead-letters independently of this request.
   */
  async createNotification(dto: CreateNotificationDto) {
    const created = await this.prisma.notification.create({
      data: {
        userId: dto.userId,
        actorId: dto.actorId,
        type: dto.type ?? NotificationType.SYSTEM,
        title: dto.title,
        titleAr: dto.titleAr,
        body: dto.body,
        bodyAr: dto.bodyAr,
        dataJson: dto.dataJson ?? {},
        read: false,
      },
    });

    await this.queue?.enqueue({
      idempotencyKey: `PUSH:NOTIFICATION:${created.id}`,
      provider: 'PUSH',
      eventType: 'DEVICE_PUSH_DISPATCH',
      resourceId: created.id,
      payloadJson: {
        userId: created.userId,
        title: created.title,
        body: created.body,
        dataJson: created.dataJson ?? {},
        workspaceId: dto.workspaceId ?? null,
      },
    });
    return created;
  }

  /**
   * Bulk variant for nightly/reminder batches: one notification insert per
   * recipient plus one queued push per recipient, no network call in the request.
   */
  async createNotifications(dtos: CreateNotificationDto[]) {
    if (dtos.length === 0) return [];

    const rows = dtos.map((dto) => ({
      id: randomUUID(),
      userId: dto.userId,
      actorId: dto.actorId ?? null,
      type: dto.type ?? NotificationType.SYSTEM,
      title: dto.title,
      titleAr: dto.titleAr,
      body: dto.body,
      bodyAr: dto.bodyAr,
      dataJson: dto.dataJson ?? {},
      read: false,
    }));

    await this.prisma.notification.createMany({ data: rows });
    await this.queue?.enqueueMany(
      rows.map((row, index) => ({
        idempotencyKey: `PUSH:NOTIFICATION:${row.id}`,
        provider: 'PUSH' as IntegrationProvider,
        eventType: 'DEVICE_PUSH_DISPATCH',
        resourceId: row.id,
        payloadJson: {
          userId: row.userId,
          title: row.title,
          body: row.body,
          dataJson: row.dataJson ?? {},
          workspaceId: dtos[index]?.workspaceId ?? null,
        },
      })),
    );

    return rows;
  }

  /**
   * PushOutboxHandler delivery step: fan the notification out to the recipient's
   * registered Expo tokens. Throws on a transport failure so the queue retries;
   * a user with no registered device is a successful no-op.
   */
  async dispatchPush(event: IntegrationOutboxEvent): Promise<string | null> {
    const payload = (event.payloadJson ?? {}) as {
      userId?: string;
      title?: string;
      body?: string;
      dataJson?: Record<string, unknown>;
    };
    if (!payload.userId) {
      throw new Error('Push outbox row is missing a userId.');
    }

    const tokens = await this.prisma.deviceToken.findMany({
      where: { userId: payload.userId },
      select: { id: true, token: true },
    });
    const expoTokens = tokens
      .map((t) => t.token)
      .filter((token) => token.startsWith('ExponentPushToken['));
    if (expoTokens.length === 0) return null;
    if (typeof fetch !== 'function') {
      throw new Error('No fetch implementation available for push delivery.');
    }

    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        expoTokens.map((to) => ({
          to,
          sound: 'default',
          title: payload.title ?? '',
          body: payload.body ?? '',
          data: payload.dataJson ?? {},
        })),
      ),
    });
    if (!res.ok) {
      throw new Error(`Expo push relay returned HTTP ${res.status}`);
    }

    const body = (await res.json().catch(() => null)) as
      | { data?: Array<{ status: string; id?: string; message?: string }> }
      | null;
    const tickets = body?.data ?? [];

    // An unregistered device is permanent, not transient: drop the token so the
    // next notification does not retry against it forever.
    const deadTokens = tickets
      .map((ticket, index) =>
        ticket.status === 'error' && ticket.message === 'DeviceNotRegistered'
          ? expoTokens[index]
          : null,
      )
      .filter((token): token is string => Boolean(token));
    if (deadTokens.length > 0) {
      await this.prisma.deviceToken
        .deleteMany({ where: { token: { in: deadTokens } } })
        .catch(() => undefined);
    }

    const delivered = tickets.filter((t) => t.status === 'ok' && t.id);
    if (delivered.length === 0) return null;
    return delivered.map((t) => t.id).join(',');
  }

  /**
   * Retrieves paginated notifications for the current authenticated user
   * along with the current unread count.
   */
  async findForUser(userId: string, query: NotificationQueryDto = {}) {
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const where: any = { userId };

    if (query.unreadOnly) {
      where.read = false;
    }

    const [notifications, unreadCount, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.notification.count({
        where: { userId, read: false },
      }),
      this.prisma.notification.count({
        where: { userId },
      }),
    ]);

    return {
      notifications,
      unreadCount,
      total,
      limit,
      offset,
    };
  }

  /**
   * Marks a specific notification as read.
   */
  async markAsRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });

    if (!existing) {
      throw new NotFoundException(`Notification ${notificationId} not found.`);
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        read: true,
        readAt: new Date(),
      },
    });
  }

  /**
   * Marks all unread notifications for a user as read.
   */
  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: {
        read: true,
        readAt: new Date(),
      },
    });

    return {
      markedCount: result.count,
      unreadCount: 0,
    };
  }

  /**
   * Registers or updates a device push token for mobile/web push notifications.
   */
  async registerDeviceToken(userId: string, dto: RegisterDeviceTokenDto) {
    return this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      update: {
        userId,
        platform: dto.platform ?? DevicePlatform.IOS,
        updatedAt: new Date(),
      },
      create: {
        userId,
        token: dto.token,
        platform: dto.platform ?? DevicePlatform.IOS,
      },
    });
  }

  /**
   * Retrieves registered push tokens for a user.
   */
  async getDeviceTokens(userId: string) {
    return this.prisma.deviceToken.findMany({
      where: { userId },
      select: { token: true, platform: true, updatedAt: true },
    });
  }

  /**
   * Scans active non-exempt employees on the target date and sends push + in-app
   * reminders to anyone who missed clock-in or forgot to check out.
   */
  async sendMissingAttendanceReminders(
    dto: MissingAttendanceReminderDto = {},
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const dateIso =
      dto.dateIso?.trim() ||
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());

    const activeEmployees = await this.prisma.user.findMany({
      where: {
        isActive: true,
        isAttendanceExempt: false,
        memberships: { some: { workspaceId, status: 'ACTIVE' } },
      },
      select: { id: true, employeeId: true, fullName: true, email: true },
    });

    const attendanceDays = await this.prisma.attendanceDay.findMany({
      where: { dateIso, workspaceId },
      select: { userId: true, status: true, firstCheckInAt: true, lastCheckOutAt: true },
    });
    const byUser = new Map(attendanceDays.map((d) => [d.userId, d]));

    const details: Array<{
      userId: string;
      employeeId: string;
      reminderType: 'MISSING_CHECK_IN' | 'MISSING_CHECK_OUT';
    }> = [];
    const batch: CreateNotificationDto[] = [];

    for (const emp of activeEmployees) {
      const day = byUser.get(emp.id);
      const missingCheckIn = !day || !day.firstCheckInAt;
      const missingCheckOut =
        !missingCheckIn && (day.status === 'INCOMPLETE' || !day.lastCheckOutAt);
      if (!missingCheckIn && !missingCheckOut) continue;

      batch.push({
        userId: emp.id,
        actorId: actorUserId,
        type: NotificationType.ATTENDANCE_ALERT,
        title: missingCheckIn
          ? 'Attendance Reminder: Clock-In Pending'
          : 'Attendance Reminder: Check-Out Pending',
        titleAr: missingCheckIn
          ? 'تذكير الحضور: لم يتم تسجيل الدخول بعد'
          : 'تذكير الانصراف: جلسة العمل لا تزال مفتوحة',
        body: missingCheckIn
          ? `You have not recorded a clock-in for ${dateIso}. Please punch in or submit a request if you are on leave.`
          : `Your attendance session for ${dateIso} is still open. Please remember to check out when finishing your shift.`,
        bodyAr: missingCheckIn
          ? `لم يتم تسجيل حضورك ليوم ${dateIso}. يرجى تسجيل الحضور عبر التطبيق.`
          : `جلسة الحضور ليوم ${dateIso} لا تزال مفتوحة. يرجى تسجيل الانصراف عند انتهاء الدوام.`,
        dataJson: {
          action: missingCheckIn ? 'MISSING_CHECK_IN' : 'MISSING_CHECK_OUT',
          dateIso,
        },
        workspaceId,
      });
      details.push({
        userId: emp.id,
        employeeId: emp.employeeId,
        reminderType: missingCheckIn ? 'MISSING_CHECK_IN' : 'MISSING_CHECK_OUT',
      });
    }

    // One bulk insert + one queued push per recipient: the request never waits on
    // the push provider, so a 500-person org cannot time out the reminder run.
    await this.createNotifications(batch);

    return {
      dateIso,
      remindersSent: details.length,
      details,
    };
  }

  /**
   * Sends a targeted HR document or compliance request notification (push + in-app + email outbox)
   * to a specific employee.
   */
  async sendHrDocumentRequest(dto: HrDocumentRequestDto, actorUserId: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const target = await this.prisma.user.findFirst({
      where: {
        id: dto.userId,
        memberships: { some: { workspaceId, status: 'ACTIVE' } },
      },
      select: { id: true, employeeId: true, email: true, fullName: true },
    });
    if (!target) {
      throw new NotFoundException(`Employee ${dto.userId} not found.`);
    }

    const notification = await this.createNotification({
      userId: target.id,
      actorId: actorUserId,
      type: NotificationType.SYSTEM,
      title: `HR Document Request: ${dto.documentType}`,
      titleAr: `طلب مستند من الموارد البشرية: ${dto.documentType}`,
      body: dto.message,
      bodyAr: dto.message,
      dataJson: {
        action: 'HR_DOCUMENT_REQUEST',
        documentType: dto.documentType,
        dueDateIso: dto.dueDateIso ?? null,
      },
      workspaceId,
    });

    await this.queue?.enqueue({
      idempotencyKey: `EMAIL:HR_DOC_REQUEST:${notification.id}`,
      provider: 'EMAIL',
      eventType: 'HR_DOCUMENT_REQUEST_EMAIL',
      resourceId: target.id,
      payloadJson: {
        to: target.email,
        employeeId: target.employeeId,
        documentType: dto.documentType,
        message: dto.message,
        dueDateIso: dto.dueDateIso ?? null,
        workspaceId: workspaceId ?? null,
      },
    });

    return {
      dispatched: true,
      notificationId: notification.id,
      employeeId: target.employeeId,
      documentType: dto.documentType,
    };
  }
}

/**
 * Registers the PUSH provider with the outbox registry so the worker owns retry
 * and dead-lettering for device pushes.
 */
@Injectable()
export class PushOutboxHandler implements OutboxDeliveryHandler, OnModuleInit {
  readonly providers: IntegrationProvider[] = ['PUSH'];

  constructor(
    private readonly notifications: NotificationsService,
    private readonly registry: OutboxHandlerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async deliver(event: IntegrationOutboxEvent): Promise<string | null> {
    return this.notifications.dispatchPush(event);
  }
}
