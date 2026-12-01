import { DocumentExpiryAlertsService } from './document-expiry-alerts.service';

/**
 * Phase C: the automated expiry-alert producer. The contract that matters is
 * "alert once per window per expiry date" — re-running the daily scan must
 * never spam the employee with a second identical notification and push.
 */
describe('DocumentExpiryAlertsService (Phase C — automated expiry alerts)', () => {
  let prisma: any;
  let notifications: any;
  let config: any;
  let service: DocumentExpiryAlertsService;

  const isoIn = (days: number, from: Date) => {
    const d = new Date(from);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const now = new Date('2026-11-29T09:00:00.000Z');

  const docExpiringIn30 = {
    id: 'doc-1',
    userId: 'emp-1',
    documentType: 'PASSPORT',
    title: 'Saudi Passport',
    expiryDateIso: isoIn(30, now),
  };

  beforeEach(() => {
    prisma = {
      employeeDocument: { findMany: jest.fn().mockResolvedValue([]) },
      notification: { findMany: jest.fn().mockResolvedValue([]) },
    };
    notifications = {
      createNotification: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    config = { get: jest.fn().mockReturnValue({ workerEnabled: false }) };
    service = new DocumentExpiryAlertsService(prisma, notifications, config);
  });

  it('does not schedule timers when the queue worker gate is off', () => {
    service.onModuleInit();
    expect(service.alertsEnabled()).toBe(false);
    service.onModuleDestroy();
  });

  it('alerts the owner when a document enters the 30-day window', async () => {
    prisma.employeeDocument.findMany.mockResolvedValue([docExpiringIn30]);

    const result = await service.runOnce(now);

    expect(result).toEqual({
      scanned: 1,
      alerted: 1,
      skippedDuplicate: 0,
      skippedNoWindow: 0,
    });
    expect(notifications.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'emp-1',
        dataJson: expect.objectContaining({
          documentId: 'doc-1',
          expiryDateIso: docExpiringIn30.expiryDateIso,
          expiryAlertWindow: 'D30',
        }),
      }),
    );
  });

  it('skips a document whose window alert was already sent (no spam on re-run)', async () => {
    prisma.employeeDocument.findMany.mockResolvedValue([docExpiringIn30]);
    prisma.notification.findMany.mockResolvedValue([
      {
        dataJson: {
          documentId: 'doc-1',
          expiryDateIso: docExpiringIn30.expiryDateIso,
          expiryAlertWindow: 'D30',
        },
      },
    ]);

    const result = await service.runOnce(now);

    expect(result.alerted).toBe(0);
    expect(result.skippedDuplicate).toBe(1);
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it('re-arms alerts after renewal: same window, new expiry date alerts again', async () => {
    const renewed = { ...docExpiringIn30, expiryDateIso: isoIn(30, now) };
    prisma.employeeDocument.findMany.mockResolvedValue([renewed]);
    prisma.notification.findMany.mockResolvedValue([
      {
        dataJson: {
          documentId: 'doc-1',
          expiryDateIso: '2026-06-01',
          expiryAlertWindow: 'D30',
        },
      },
    ]);

    const result = await service.runOnce(now);

    expect(result.alerted).toBe(1);
  });

  it('ignores documents that are not on an alert day', async () => {
    prisma.employeeDocument.findMany.mockResolvedValue([
      { ...docExpiringIn30, id: 'doc-2', expiryDateIso: isoIn(45, now) },
    ]);

    const result = await service.runOnce(now);

    expect(result).toEqual({
      scanned: 1,
      alerted: 0,
      skippedDuplicate: 0,
      skippedNoWindow: 1,
    });
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it('alerts on the day of expiry and weekly after expiry', async () => {
    prisma.employeeDocument.findMany.mockResolvedValue([
      { ...docExpiringIn30, id: 'doc-today', expiryDateIso: isoIn(0, now) },
      { ...docExpiringIn30, id: 'doc-week', expiryDateIso: isoIn(-7, now) },
      { ...docExpiringIn30, id: 'doc-off', expiryDateIso: isoIn(-3, now) },
    ]);

    const result = await service.runOnce(now);

    expect(result.alerted).toBe(2);
    expect(result.skippedNoWindow).toBe(1);
    const windows = notifications.createNotification.mock.calls.map(
      (call: any[]) => call[0].dataJson.expiryAlertWindow,
    );
    expect(windows).toEqual(expect.arrayContaining(['D0', 'EXPIRED']));
  });

  describe('windowFor', () => {
    it('maps day counts to windows', () => {
      expect(service.windowFor(60)).toBe('D60');
      expect(service.windowFor(30)).toBe('D30');
      expect(service.windowFor(7)).toBe('D7');
      expect(service.windowFor(1)).toBe('D1');
      expect(service.windowFor(0)).toBe('D0');
      expect(service.windowFor(45)).toBeNull();
      expect(service.windowFor(-7)).toBe('EXPIRED');
      expect(service.windowFor(-14)).toBe('EXPIRED');
      expect(service.windowFor(-3)).toBeNull();
    });
  });
});
