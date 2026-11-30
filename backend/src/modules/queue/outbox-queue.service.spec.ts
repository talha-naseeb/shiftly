import { ConfigService } from '@nestjs/config';
import { OutboxQueueService } from './outbox-queue.service';

describe('OutboxQueueService', () => {
  const prisma = {
    integrationOutboxEvent: {
      findUnique: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const config = { get: jest.fn() };
  let service: OutboxQueueService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new OutboxQueueService(prisma as any, config as unknown as ConfigService);
  });

  it('uses exponential backoff capped at six hours', () => {
    expect(service.backoffMs(1, 1000)).toBe(1000);
    expect(service.backoffMs(2, 1000)).toBe(2000);
    expect(service.backoffMs(3, 1000)).toBe(4000);
    expect(service.backoffMs(99, 30000)).toBe(6 * 60 * 60 * 1000);
  });

  it('falls back to safe queue defaults when config is absent', () => {
    config.get.mockReturnValue(undefined);
    expect(service.settings()).toEqual({
      pollIntervalMs: 5000,
      batchSize: 25,
      maxAttempts: 5,
      backoffBaseMs: 30000,
      staleLockMs: 300000,
    });
  });

  it('does not touch the database for an empty batch', async () => {
    await expect(service.enqueueMany([])).resolves.toBe(0);
    expect(prisma.integrationOutboxEvent.createMany).not.toHaveBeenCalled();
  });

  it('never steals a row another worker is already running', async () => {
    const running = { id: 'job-1', status: 'RUNNING' };
    prisma.integrationOutboxEvent.findUnique.mockResolvedValue(running);

    await expect(service.requeue('job-1')).resolves.toBe(running);
    expect(prisma.integrationOutboxEvent.update).not.toHaveBeenCalled();
  });
});
