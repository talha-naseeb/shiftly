import { NotificationsService } from './notifications.service';
import { NotificationType, DevicePlatform } from '@prisma/client';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: any;
  let queue: any;

  beforeEach(() => {
    prisma = {
      notification: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn(),
      },
      deviceToken: {
        upsert: jest.fn(),
        findMany: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    queue = { enqueue: jest.fn().mockResolvedValue({ id: 'outbox-1' }) };
    service = new NotificationsService(prisma, queue);
  });

  it('creates a durable notification', async () => {
    const mockCreated = {
      id: 'notif-1',
      userId: 'user-1',
      title: 'Leave Approved',
      body: 'Your leave request has been approved.',
      type: NotificationType.LEAVE_APPROVAL,
      read: false,
    };
    prisma.notification.create.mockResolvedValueOnce(mockCreated);

    const result = await service.createNotification({
      userId: 'user-1',
      title: 'Leave Approved',
      body: 'Your leave request has been approved.',
      type: NotificationType.LEAVE_APPROVAL,
    });

    expect(result).toEqual(mockCreated);
    expect(prisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        title: 'Leave Approved',
        read: false,
      }),
    });
  });

  it('queues the bulk reminder batch without waiting for a push provider', async () => {
    prisma.notification.createMany = jest.fn().mockResolvedValue({ count: 1 });
    queue.enqueueMany = jest.fn().mockResolvedValue(1);

    await service.createNotifications([
      {
        userId: 'user-1',
        type: NotificationType.ATTENDANCE_ALERT,
        title: 'Attendance Reminder',
        body: 'Clock in',
      },
    ]);

    expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);
    expect(queue.enqueueMany).toHaveBeenCalledWith([
      expect.objectContaining({ provider: 'PUSH', eventType: 'DEVICE_PUSH_DISPATCH' }),
    ]);
  });

  it('treats a user without a registered device as a successful push no-op', async () => {
    prisma.deviceToken.findMany.mockResolvedValueOnce([]);
    const event = {
      payloadJson: { userId: 'user-1', title: 'Title', body: 'Body' },
    } as any;

    await expect(service.dispatchPush(event)).resolves.toBeNull();
  });

  it('throws on an upstream push failure so the outbox can retry', async () => {
    prisma.deviceToken.findMany.mockResolvedValueOnce([
      { id: 'tok-1', token: 'ExponentPushToken[one]' },
    ]);
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('upstream down', { status: 503 }));

    try {
      await expect(
        service.dispatchPush({
          payloadJson: { userId: 'user-1', title: 'Title', body: 'Body' },
        } as any),
      ).rejects.toThrow('HTTP 503');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('drops a device token Expo says is no longer registered', async () => {
    prisma.deviceToken.findMany.mockResolvedValueOnce([
      { id: 'tok-1', token: 'ExponentPushToken[dead]' },
    ]);
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ status: 'error', message: 'DeviceNotRegistered' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expect(
        service.dispatchPush({
          payloadJson: { userId: 'user-1', title: 'Title', body: 'Body' },
        } as any),
      ).resolves.toBeNull();
      expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
        where: { token: { in: ['ExponentPushToken[dead]'] } },
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('retrieves user notifications and unread count', async () => {
    const mockItems = [{ id: 'notif-1', read: false }, { id: 'notif-2', read: true }];
    prisma.notification.findMany.mockResolvedValueOnce(mockItems);
    prisma.notification.count
      .mockResolvedValueOnce(1) // unread count
      .mockResolvedValueOnce(2); // total count

    const result = await service.findForUser('user-1', { limit: 10, offset: 0 });

    expect(result.notifications).toEqual(mockItems);
    expect(result.unreadCount).toBe(1);
    expect(result.total).toBe(2);
  });

  it('marks a notification as read', async () => {
    prisma.notification.findFirst.mockResolvedValueOnce({ id: 'notif-1', userId: 'user-1' });
    prisma.notification.update.mockResolvedValueOnce({ id: 'notif-1', read: true });

    const result = await service.markAsRead('user-1', 'notif-1');

    expect(result.read).toBe(true);
    expect(prisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'notif-1' },
      data: expect.objectContaining({ read: true }),
    });
  });

  it('marks all unread notifications as read', async () => {
    prisma.notification.updateMany.mockResolvedValueOnce({ count: 5 });

    const result = await service.markAllAsRead('user-1');

    expect(result.markedCount).toBe(5);
    expect(result.unreadCount).toBe(0);
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', read: false },
      data: expect.objectContaining({ read: true }),
    });
  });

  it('registers a device push token', async () => {
    const mockToken = { id: 'tok-1', userId: 'user-1', token: 'expo-token-123', platform: DevicePlatform.IOS };
    prisma.deviceToken.upsert.mockResolvedValueOnce(mockToken);

    const result = await service.registerDeviceToken('user-1', {
      token: 'expo-token-123',
      platform: DevicePlatform.IOS,
    });

    expect(result).toEqual(mockToken);
    expect(prisma.deviceToken.upsert).toHaveBeenCalledWith({
      where: { token: 'expo-token-123' },
      update: expect.objectContaining({ userId: 'user-1' }),
      create: expect.objectContaining({ userId: 'user-1', token: 'expo-token-123' }),
    });
  });
});
