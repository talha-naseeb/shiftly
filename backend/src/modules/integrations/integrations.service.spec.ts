import { IntegrationsService } from './integrations.service';

/**
 * Phase D: the admin outbox list/stats are workspace-scoped. The platform
 * operator (workspaceId === undefined) keeps the platform-wide view; a
 * workspace admin only ever sees their own workspace's rows; a caller with
 * no workspace context fails closed.
 */
describe('IntegrationsService outbox workspace scoping (Phase D)', () => {
  function buildService() {
    const prisma = {
      integrationOutboxEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const queue = {
      stats: jest
        .fn()
        .mockResolvedValue({ pending: 9, running: 1, delivered: 40, failed: 2, dead: 1 }),
    };
    const worker = {};
    const config = { get: jest.fn() };
    const service = new IntegrationsService(
      prisma as any,
      queue as any,
      worker as any,
      config as any,
    );
    return { prisma, queue, service };
  }

  it('scopes the outbox list to the caller workspace', async () => {
    const { prisma, service } = buildService();

    await service.listOutboxEvents({ workspaceId: 'ws-a' });

    expect(prisma.integrationOutboxEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-a' }),
      }),
    );
  });

  it('leaves the list unscoped for the platform operator', async () => {
    const { prisma, service } = buildService();

    await service.listOutboxEvents({ workspaceId: undefined });

    const where = prisma.integrationOutboxEvent.findMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('workspaceId');
  });

  it('fails closed when the caller has no workspace context', async () => {
    const { prisma, service } = buildService();

    const rows = await service.listOutboxEvents({ workspaceId: null });

    expect(rows).toEqual([]);
    expect(prisma.integrationOutboxEvent.findMany).not.toHaveBeenCalled();
  });

  it('scopes stats by workspace via per-status counts', async () => {
    const { prisma, queue, service } = buildService();
    prisma.integrationOutboxEvent.count.mockImplementation(
      ({ where }: { where: { status: string } }) =>
        Promise.resolve(where.status === 'PENDING' ? 3 : where.status === 'DEAD' ? 1 : 0),
    );

    const stats = await service.getOutboxStats('ws-a');

    expect(prisma.integrationOutboxEvent.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: 'ws-a' }),
      }),
    );
    expect(queue.stats).not.toHaveBeenCalled();
    expect(stats).toEqual({ pending: 3, running: 0, delivered: 0, failed: 0, dead: 1 });
  });

  it('uses the platform-wide queue stats for the platform operator', async () => {
    const { queue, service } = buildService();

    const stats = await service.getOutboxStats(undefined);

    expect(queue.stats).toHaveBeenCalledTimes(1);
    expect(stats.pending).toBe(9);
  });

  it('returns zeroed stats when the caller has no workspace context', async () => {
    const { prisma, queue, service } = buildService();

    const stats = await service.getOutboxStats(null);

    expect(stats).toEqual({ pending: 0, running: 0, delivered: 0, failed: 0, dead: 0 });
    expect(prisma.integrationOutboxEvent.count).not.toHaveBeenCalled();
    expect(queue.stats).not.toHaveBeenCalled();
  });
});
