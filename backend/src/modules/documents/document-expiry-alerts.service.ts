import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface ExpiryAlertRunResult {
  scanned: number;
  alerted: number;
  skippedDuplicate: number;
  skippedNoWindow: number;
}

/**
 * Phase C: automated document-expiry alerts.
 *
 * `DocumentsService.sendExpiryReminders` already lets an HR admin trigger
 * reminders manually, but nothing ran it on a schedule, and it had no memory:
 * every trigger created a fresh notification (and a fresh push) for the same
 * document. This service is the missing producer. Once a day it scans every
 * document with an expiry date and alerts the owner at fixed windows
 * (60 / 30 / 7 / 1 / 0 days before expiry, then weekly once expired).
 *
 * Deduplication needs no schema change and no extra table: each alert is a
 * normal Notification whose `dataJson` carries
 * `{ documentId, expiryDateIso, expiryAlertWindow }`. Before alerting, the
 * service checks the owner's recent notifications for the same triple, so a
 * document is alerted once per window per expiry date — and renewing the
 * document (a new `expiryDateIso`) re-arms every window. The Notification row
 * stays the source of truth and the push itself rides the outbox queue via
 * `NotificationsService.createNotification`, so a dead push provider retries
 * and dead-letters independently of this scan.
 *
 * The scan is a system job across workspaces (the same platform-wide posture
 * as the outbox table itself), but an alert only ever goes to the document's
 * own owner about their own document, so no tenant data crosses workspaces.
 */
@Injectable()
export class DocumentExpiryAlertsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(DocumentExpiryAlertsService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private timer: NodeJS.Timeout | null = null;

  /** Days-until-expiry values that trigger an alert. */
  static readonly UPCOMING_WINDOWS = [60, 30, 7, 1, 0];
  static readonly INITIAL_DELAY_MS = 5 * 60 * 1000;
  static readonly INTERVAL_MS = 24 * 60 * 60 * 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (!this.alertsEnabled()) return;
    this.initialTimer = setTimeout(() => {
      void this.runSafely();
    }, DocumentExpiryAlertsService.INITIAL_DELAY_MS);
    this.initialTimer.unref();
    this.timer = setInterval(() => {
      void this.runSafely();
    }, DocumentExpiryAlertsService.INTERVAL_MS);
    // Never hold the process open for the alert scan alone.
    this.timer.unref();
    this.logger.log('Document expiry alerts scheduled (daily scan)');
  }

  onModuleDestroy(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Same gate as the outbox worker: off in tests, overridable by env. */
  alertsEnabled(): boolean {
    return (
      this.config.get<{ workerEnabled?: boolean }>('queue')?.workerEnabled ??
      true
    );
  }

  /**
   * The alert window for a document, or null when today is not an alert day.
   * Upcoming windows are the exact day counts in UPCOMING_WINDOWS; an expired
   * document re-alerts weekly (every 7th day past expiry).
   */
  windowFor(daysUntilExpiry: number): string | null {
    if (daysUntilExpiry >= 0) {
      return DocumentExpiryAlertsService.UPCOMING_WINDOWS.includes(
        daysUntilExpiry,
      )
        ? `D${daysUntilExpiry}`
        : null;
    }
    return daysUntilExpiry % 7 === 0 ? 'EXPIRED' : null;
  }

  /** One scan. Safe to call directly from tests or an operator endpoint. */
  async runOnce(now: Date = new Date()): Promise<ExpiryAlertRunResult> {
    const docs = await this.prisma.employeeDocument.findMany({
      where: { expiryDateIso: { not: null } },
      select: {
        id: true,
        userId: true,
        documentType: true,
        title: true,
        expiryDateIso: true,
      },
      orderBy: { expiryDateIso: 'asc' },
    });

    let alerted = 0;
    let skippedDuplicate = 0;
    let skippedNoWindow = 0;

    for (const doc of docs) {
      const daysUntilExpiry = this.daysUntilExpiry(doc.expiryDateIso!, now);
      const window = this.windowFor(daysUntilExpiry);
      if (!window) {
        skippedNoWindow += 1;
        continue;
      }
      if (await this.alreadyAlerted(doc.userId, doc.id, doc.expiryDateIso!, window)) {
        skippedDuplicate += 1;
        continue;
      }

      const statusLabel =
        daysUntilExpiry < 0
          ? 'has expired'
          : daysUntilExpiry === 0
            ? `expires today (${doc.expiryDateIso})`
            : `expires in ${daysUntilExpiry} day(s) on ${doc.expiryDateIso}`;

      await this.notifications.createNotification({
        userId: doc.userId,
        type: NotificationType.SYSTEM,
        title: `Document Expiry Reminder: ${doc.title}`,
        titleAr: `تذكير بانتهاء صلاحية المستند: ${doc.title}`,
        body: `Your ${doc.title} (${doc.documentType}) ${statusLabel}. Please upload a renewed copy in your Document Vault.`,
        dataJson: {
          documentId: doc.id,
          documentType: doc.documentType,
          expiryDateIso: doc.expiryDateIso,
          expiryAlertWindow: window,
        },
      });
      alerted += 1;
    }

    return { scanned: docs.length, alerted, skippedDuplicate, skippedNoWindow };
  }

  /** Whole days from `now` (UTC) to an ISO calendar date, as in DocumentsService. */
  private daysUntilExpiry(expiryDateIso: string, now: Date): number {
    const todayIso = now.toISOString().slice(0, 10);
    const todayMs = new Date(`${todayIso}T00:00:00.000Z`).getTime();
    const expiryMs = new Date(`${expiryDateIso}T00:00:00.000Z`).getTime();
    return Math.round((expiryMs - todayMs) / (1000 * 60 * 60 * 24));
  }

  /**
   * True when this owner already received this exact alert (same document,
   * same expiry date, same window). Checked in JS over the owner's recent
   * notifications so no JSON-path query dialect is involved.
   */
  private async alreadyAlerted(
    userId: string,
    documentId: string,
    expiryDateIso: string,
    window: string,
  ): Promise<boolean> {
    const recent = await this.prisma.notification.findMany({
      where: { userId, type: NotificationType.SYSTEM },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { dataJson: true },
    });
    return recent.some((row) => {
      const data = (row.dataJson ?? {}) as Record<string, unknown>;
      return (
        data.documentId === documentId &&
        data.expiryDateIso === expiryDateIso &&
        data.expiryAlertWindow === window
      );
    });
  }

  private async runSafely(): Promise<void> {
    try {
      const result = await this.runOnce();
      if (result.alerted > 0) {
        this.logger.log(
          `Document expiry alerts: ${result.alerted} sent, ${result.skippedDuplicate} duplicates skipped, ${result.scanned} scanned`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Document expiry alert scan failed: ${(err as Error)?.message}`,
      );
    }
  }
}
