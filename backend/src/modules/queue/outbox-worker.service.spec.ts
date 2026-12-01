import { OutboxWorkerService } from './outbox-worker.service';

/**
 * Phase C: the worker turns queued rows into delivered side effects. These
 * tests pin the drain contract — a killed or failing handler never loses a
 * row, and a row with no registered handler fails through the queue's retry
 * path instead of being dropped.
 */
describe('OutboxWorkerService (Phase C — outbox drain)', () => {
  let queue: any;
  let registry: any;
  let config: any;
  let worker: OutboxWorkerService;

  const row = {
    id: 'evt-1',
    provider: 'PUSH',
    eventType: 'DEVICE_PUSH_DISPATCH',
    status: 'RUNNING',
    attempts: 1,
  };

  beforeEach(() => {
    queue = {
      settings: jest.fn().mockReturnValue({ pollIntervalMs: 5000 }),
      releaseStaleLocks: jest.fn().mockResolvedValue(0),
      claimDue: jest.fn().mockResolvedValue([]),
      claimOne: jest.fn(),
      reload: jest.fn(),
      markDelivered: jest.fn().mockResolvedValue(undefined),
      markFailure: jest.fn().mockImplementation((id: string) =>
        Promise.resolve({ id, attempts: 1, status: 'FAILED' }),
      ),
    };
    registry = { get: jest.fn() };
    config = { get: jest.fn().mockReturnValue({ workerEnabled: false }) };
    worker = new OutboxWorkerService(queue, registry, config);
  });

  it('does not start the poll loop when the worker is disabled (tests)', () => {
    worker.onModuleInit();
    expect(queue.settings).not.toHaveBeenCalled();
    worker.onModuleDestroy();
  });

  it('delivers a claimed row through its registered handler', async () => {
    queue.claimDue.mockResolvedValue([row]);
    registry.get.mockReturnValue({
      deliver: jest.fn().mockResolvedValue('ext-msg-1'),
    });

    const result = await worker.drainOnce();

    expect(result).toEqual({ released: 0, claimed: 1, delivered: 1, failed: 0 });
    expect(queue.markDelivered).toHaveBeenCalledWith('evt-1', 'ext-msg-1');
    expect(queue.markFailure).not.toHaveBeenCalled();
  });

  it('records a failure (retry/dead-letter path) when the handler throws', async () => {
    queue.claimDue.mockResolvedValue([row]);
    registry.get.mockReturnValue({
      deliver: jest.fn().mockRejectedValue(new Error('Expo relay 500')),
    });

    const result = await worker.drainOnce();

    expect(result.delivered).toBe(0);
    expect(result.failed).toBe(1);
    expect(queue.markFailure).toHaveBeenCalledWith(
      'evt-1',
      expect.objectContaining({ message: 'Expo relay 500' }),
    );
    expect(queue.markDelivered).not.toHaveBeenCalled();
  });

  it('fails a row with no registered handler instead of dropping it', async () => {
    queue.claimDue.mockResolvedValue([row]);
    registry.get.mockReturnValue(null);

    const result = await worker.drainOnce();

    expect(result.failed).toBe(1);
    expect(queue.markFailure).toHaveBeenCalledWith(
      'evt-1',
      expect.objectContaining({
        message: 'No outbox handler registered for PUSH',
      }),
    );
  });

  it('releases stale locks before claiming (worker killed mid-job resumes)', async () => {
    queue.releaseStaleLocks.mockResolvedValue(2);
    queue.claimDue.mockResolvedValue([]);

    const result = await worker.drainOnce();

    expect(result.released).toBe(2);
    expect(queue.releaseStaleLocks).toHaveBeenCalledTimes(1);
    expect(queue.claimDue).toHaveBeenCalledTimes(1);
  });

  it('deliverNow returns null when the row was already claimed elsewhere', async () => {
    queue.claimOne.mockResolvedValue(null);

    await expect(worker.deliverNow(row as any)).resolves.toBeNull();
    expect(registry.get).not.toHaveBeenCalled();
  });

  it('deliverNow delivers inline and returns the settled row', async () => {
    queue.claimOne.mockResolvedValue(row);
    queue.reload.mockResolvedValue({ ...row, status: 'DELIVERED' });
    registry.get.mockReturnValue({
      deliver: jest.fn().mockResolvedValue('ext-9'),
    });

    const settled = await worker.deliverNow(row as any);

    expect(settled?.status).toBe('DELIVERED');
    expect(queue.markDelivered).toHaveBeenCalledWith('evt-1', 'ext-9');
  });
});
