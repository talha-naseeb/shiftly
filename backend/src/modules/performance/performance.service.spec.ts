import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PerformanceService } from './performance.service';

/**
 * Phase G — PerformanceService unit specs.
 *
 * The Prisma mock is a small in-memory fake implementing just the query
 * shapes PerformanceService issues (equality / `in` / `not: null` / OR,
 * createdAt ordering, take/skip, and the includes the service requests), so
 * the state machine, the per-viewer response shaping and the visibility
 * rules run against the REAL service code.
 */

const WS = 'ws-1';
const WS2 = 'ws-2';

const HR = 'user-hr';
const MGR = 'user-mgr';
const EMP = 'user-emp'; // reports to MGR
const PEER = 'user-peer'; // reports to MGR, peer of EMP
const OTHER_MGR_EMP = 'user-other'; // reports to user-mgr2 (not in cast below)

let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;
const tick = () => new Date(1_700_000_000_000 + ++seq * 1000);

function matches(row: any, where: any): boolean {
  for (const [key, value] of Object.entries(where ?? {})) {
    if (value === undefined) continue;
    if (key === 'OR') {
      if (!(value as any[]).some((w) => matches(row, w))) return false;
      continue;
    }
    if (key === 'AND') {
      if (!(value as any[]).every((w) => matches(row, w))) return false;
      continue;
    }
    if (
      value !== null &&
      typeof value === 'object' &&
      !(value instanceof Date)
    ) {
      if ('in' in (value as any)) {
        if (!(value as any).in.includes(row[key])) return false;
        continue;
      }
      if ('not' in (value as any)) {
        if ((row[key] ?? null) === (value as any).not) return false;
        continue;
      }
      continue; // nested relation filters are not used by the service here
    }
    if (row[key] !== value) return false;
  }
  return true;
}

function applyQuery(rows: any[], args: any = {}) {
  let out = rows.filter((r) => matches(r, args.where));
  const orderBy = args.orderBy ?? {};
  const [field, dir] = Object.entries(orderBy)[0] ?? [];
  if (field) {
    out = [...out].sort((a, b) => {
      const av = a[field]?.getTime?.() ?? a[field];
      const bv = b[field]?.getTime?.() ?? b[field];
      return dir === 'desc' ? (bv > av ? 1 : -1) : av > bv ? 1 : -1;
    });
  }
  if (args.skip) out = out.slice(args.skip);
  if (args.take !== undefined) out = out.slice(0, args.take);
  return out;
}

function makePrismaFake() {
  const db = {
    users: [] as any[],
    memberships: [] as any[],
    branches: [] as any[],
    cycles: [] as any[],
    evaluations: [] as any[],
    goals: [] as any[],
    feedback: [] as any[],
  };

  const userById = (id: string) => db.users.find((u) => u.id === id);
  const pick = (obj: any, select: any) => {
    if (!obj) return obj;
    if (!select) return obj;
    const out: any = {};
    for (const key of Object.keys(select)) {
      if (select[key]) out[key] = obj[key];
    }
    return out;
  };
  const attachEval = (row: any, include: any) => {
    if (!row) return row;
    const out = { ...row };
    if (include?.user) out.user = pick(userById(row.userId), include.user.select);
    return out;
  };
  const attachGoal = (row: any, include: any) => {
    if (!row) return row;
    const out = { ...row };
    if (include?.owner) out.owner = pick(userById(row.ownerUserId), include.owner.select);
    if (include?.branch)
      out.branch = pick(db.branches.find((b) => b.id === row.branchId), include.branch.select);
    if (include?.cycle)
      out.cycle = pick(db.cycles.find((c) => c.id === row.cycleId), include.cycle.select);
    return out;
  };
  const attachFeedback = (row: any, include: any) => {
    if (!row) return row;
    const out = { ...row };
    if (include?.subject) out.subject = pick(userById(row.subjectUserId), include.subject.select);
    if (include?.reviewer) out.reviewer = pick(userById(row.reviewerUserId), include.reviewer.select);
    if (include?.cycle)
      out.cycle = pick(db.cycles.find((c) => c.id === row.cycleId), include.cycle.select);
    return out;
  };
  const withCount = (row: any, args: any) => {
    if (!row) return row;
    if (!args?.include?._count) return row;
    return {
      ...row,
      _count: {
        evaluations: db.evaluations.filter((e) => e.cycleId === row.id).length,
      },
    };
  };

  const prisma: any = {
    user: {
      findMany: jest.fn(async (args: any = {}) => applyQuery(db.users, args)),
      findUnique: jest.fn(async ({ where }: any) =>
        db.users.find((u) => u.id === where.id) ?? null,
      ),
    },
    membership: {
      findMany: jest.fn(async (args: any = {}) => applyQuery(db.memberships, args)),
      findFirst: jest.fn(async (args: any = {}) => {
        const row = db.memberships.find((m) => matches(m, args.where)) ?? null;
        if (row && args.include?.user) return { ...row, user: userById(row.userId) };
        return row;
      }),
    },
    branch: {
      findFirst: jest.fn(async (args: any = {}) =>
        db.branches.find((b) => matches(b, args.where)) ?? null,
      ),
    },
    performanceCycle: {
      create: jest.fn(async ({ data }: any) => {
        const row = {
          id: nextId('cycle'),
          status: 'DRAFT',
          releasedAt: null,
          closedAt: null,
          createdAt: tick(),
          updatedAt: tick(),
          ...data,
        };
        db.cycles.push(row);
        return row;
      }),
      findFirst: jest.fn(async (args: any = {}) =>
        withCount(db.cycles.find((c) => matches(c, args.where)) ?? null, args),
      ),
      findMany: jest.fn(async (args: any = {}) =>
        applyQuery(db.cycles, args).map((c) => withCount(c, args)),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const row = db.cycles.find((c) => c.id === where.id);
        Object.assign(row, data, { updatedAt: tick() });
        return row;
      }),
    },
    performanceEvaluation: {
      createMany: jest.fn(async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const item of data) {
          const dupe = db.evaluations.some(
            (e) => e.cycleId === item.cycleId && e.userId === item.userId,
          );
          if (dupe && skipDuplicates) continue;
          db.evaluations.push({
            id: nextId('eval'),
            selfRating: null,
            selfComments: null,
            selfSubmittedAt: null,
            managerId: null,
            managerRating: null,
            managerComments: null,
            managerSubmittedAt: null,
            finalRating: null,
            finalComments: null,
            calibratedById: null,
            calibratedAt: null,
            createdAt: tick(),
            updatedAt: tick(),
            ...item,
          });
          count += 1;
        }
        return { count };
      }),
      findMany: jest.fn(async (args: any = {}) =>
        applyQuery(db.evaluations, args).map((r) => attachEval(r, args.include)),
      ),
      findFirst: jest.fn(async (args: any = {}) =>
        attachEval(db.evaluations.find((e) => matches(e, args.where)) ?? null, args.include),
      ),
      upsert: jest.fn(async ({ where, create, include }: any) => {
        const key = where.cycleId_userId;
        let row = db.evaluations.find(
          (e) => e.cycleId === key.cycleId && e.userId === key.userId,
        );
        if (!row) {
          row = {
            id: nextId('eval'),
            selfRating: null,
            selfComments: null,
            selfSubmittedAt: null,
            managerId: null,
            managerRating: null,
            managerComments: null,
            managerSubmittedAt: null,
            finalRating: null,
            finalComments: null,
            calibratedById: null,
            calibratedAt: null,
            createdAt: tick(),
            updatedAt: tick(),
            ...create,
          };
          db.evaluations.push(row);
        }
        return attachEval(row, include);
      }),
      update: jest.fn(async ({ where, data, include }: any) => {
        const row = db.evaluations.find((e) => e.id === where.id);
        Object.assign(row, data, { updatedAt: tick() });
        return attachEval(row, include);
      }),
    },
    performanceGoal: {
      create: jest.fn(async ({ data, include }: any) => {
        const row = {
          id: nextId('goal'),
          status: 'ACTIVE',
          createdAt: tick(),
          updatedAt: tick(),
          ...data,
        };
        db.goals.push(row);
        return attachGoal(row, include);
      }),
      findFirst: jest.fn(async (args: any = {}) =>
        attachGoal(db.goals.find((g) => matches(g, args.where)) ?? null, args.include),
      ),
      findMany: jest.fn(async (args: any = {}) =>
        applyQuery(db.goals, args).map((g) => attachGoal(g, args.include)),
      ),
      update: jest.fn(async ({ where, data, include }: any) => {
        const row = db.goals.find((g) => g.id === where.id);
        Object.assign(row, data, { updatedAt: tick() });
        return attachGoal(row, include);
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = db.goals.findIndex((g) => g.id === where.id);
        return db.goals.splice(idx, 1)[0];
      }),
    },
    performanceFeedback: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where.cycleId_subjectUserId_reviewerUserId;
        return (
          db.feedback.find(
            (f) =>
              f.cycleId === key.cycleId &&
              f.subjectUserId === key.subjectUserId &&
              f.reviewerUserId === key.reviewerUserId,
          ) ?? null
        );
      }),
      findFirst: jest.fn(async (args: any = {}) =>
        attachFeedback(db.feedback.find((f) => matches(f, args.where)) ?? null, args.include),
      ),
      findMany: jest.fn(async (args: any = {}) =>
        applyQuery(db.feedback, args).map((f) => attachFeedback(f, args.include)),
      ),
      create: jest.fn(async ({ data, include }: any) => {
        const row = {
          id: nextId('fb'),
          status: 'REQUESTED',
          rating: null,
          comments: null,
          submittedAt: null,
          createdAt: tick(),
          updatedAt: tick(),
          ...data,
        };
        db.feedback.push(row);
        return attachFeedback(row, include);
      }),
      update: jest.fn(async ({ where, data, include }: any) => {
        const row = db.feedback.find((f) => f.id === where.id);
        Object.assign(row, data, { updatedAt: tick() });
        return attachFeedback(row, include);
      }),
    },
  };

  return { prisma, db };
}

function seedCast(db: any) {
  const users = [
    { id: HR, employeeId: 'E-HR', fullName: 'Hana HR', department: 'People', jobTitle: 'HR Manager', managerId: null, isActive: true },
    { id: MGR, employeeId: 'E-MGR', fullName: 'Moe Manager', department: 'Engineering', jobTitle: 'Engineering Manager', managerId: null, isActive: true },
    { id: EMP, employeeId: 'E-EMP', fullName: 'Ema Employee', department: 'Engineering', jobTitle: 'Engineer', managerId: MGR, isActive: true },
    { id: PEER, employeeId: 'E-PEER', fullName: 'Pia Peer', department: 'Engineering', jobTitle: 'Engineer', managerId: MGR, isActive: true },
    { id: OTHER_MGR_EMP, employeeId: 'E-OTH', fullName: 'Omar Other', department: 'Sales', jobTitle: 'Rep', managerId: 'user-mgr2', isActive: true },
  ];
  db.users.push(...users);
  for (const u of users) {
    db.memberships.push({
      id: `mem-${u.id}`,
      workspaceId: WS,
      userId: u.id,
      status: 'ACTIVE',
      role: u.id === HR ? 'HR_ADMIN' : u.id === MGR ? 'MANAGER' : 'EMPLOYEE',
    });
  }
  db.branches.push({ id: 'branch-eng', workspaceId: WS, name: 'HQ', nameAr: null });
}

describe('PerformanceService (Phase G)', () => {
  let service: PerformanceService;
  let db: any;
  let audit: { record: jest.Mock };
  let notifications: { createNotification: jest.Mock; createNotifications: jest.Mock };

  beforeEach(() => {
    seq = 0;
    const fake = makePrismaFake();
    db = fake.db;
    seedCast(db);
    audit = { record: jest.fn(async () => undefined) };
    notifications = {
      createNotification: jest.fn(async () => ({})),
      createNotifications: jest.fn(async () => []),
    };
    service = new PerformanceService(
      fake.prisma as any,
      audit as any,
      notifications as any,
    );
  });

  const newCycle = () =>
    service.createCycle(
      HR,
      {
        name: 'FY2026 Review',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-12-31T00:00:00.000Z',
      },
      WS,
    );

  const advance = (cycleId: string, toStatus: any, actor = HR, role = 'HR_ADMIN') =>
    service.advanceCycle(actor, role, cycleId, { toStatus }, WS);

  describe('cycle state machine', () => {
    it('rejects skipping a stage (DRAFT -> MANAGER_REVIEW)', async () => {
      const cycle = await newCycle();
      await expect(advance(cycle.id, 'MANAGER_REVIEW')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('rejects advancing by a non-HR actor', async () => {
      const cycle = await newCycle();
      await expect(
        advance(cycle.id, 'SELF_REVIEW', MGR, 'MANAGER'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('snapshots participants and notifies them when SELF_REVIEW opens', async () => {
      const cycle = await newCycle();
      const updated = await advance(cycle.id, 'SELF_REVIEW');
      expect(updated.status).toBe('SELF_REVIEW');
      expect(db.evaluations).toHaveLength(5);
      expect(notifications.createNotifications).toHaveBeenCalledTimes(1);
      const dtos = notifications.createNotifications.mock.calls[0][0];
      expect(dtos).toHaveLength(5);
      expect(dtos[0].type).toBe('PERFORMANCE_CYCLE_OPENED');
      expect(dtos[0].workspaceId).toBe(WS);
    });

    it('walks the full lifecycle and then refuses to advance further', async () => {
      const cycle = await newCycle();
      await advance(cycle.id, 'SELF_REVIEW');
      await advance(cycle.id, 'MANAGER_REVIEW');
      await advance(cycle.id, 'CALIBRATION');
      const released = await advance(cycle.id, 'RELEASED');
      expect(released.releasedAt).toBeInstanceOf(Date);
      const closed = await advance(cycle.id, 'CLOSED');
      expect(closed.closedAt).toBeInstanceOf(Date);
      await expect(advance(cycle.id, 'CLOSED')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('backfills finalRating from managerRating on release', async () => {
      const cycle = await newCycle();
      await advance(cycle.id, 'SELF_REVIEW');
      await advance(cycle.id, 'MANAGER_REVIEW');
      await service.submitManagerEvaluation(
        cycle.id, EMP, MGR, 'MANAGER',
        { rating: 4, comments: 'solid' }, WS,
      );
      await advance(cycle.id, 'CALIBRATION');
      await advance(cycle.id, 'RELEASED');
      const row = db.evaluations.find((e: any) => e.userId === EMP);
      expect(row.finalRating).toBe(4);
    });

    it('returns 404 for a cycle from another workspace', async () => {
      const cycle = await newCycle();
      await expect(
        service.getCycle(cycle.id, WS2),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.advanceCycle(HR, 'HR_ADMIN', cycle.id, { toStatus: 'SELF_REVIEW' as any }, WS2),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('evaluations and release-gated visibility', () => {
    async function cycleInSelfReview() {
      const cycle = await newCycle();
      await advance(cycle.id, 'SELF_REVIEW');
      return cycle;
    }

    it('rejects a self-evaluation while the cycle is DRAFT', async () => {
      const cycle = await newCycle();
      await expect(
        service.submitSelfEvaluation(cycle.id, EMP, { rating: 4 }, WS),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('stores a self-evaluation and never leaks manager fields pre-release', async () => {
      const cycle = await cycleInSelfReview();
      const result: any = await service.submitSelfEvaluation(
        cycle.id, EMP, { rating: 5, comments: 'great year' }, WS,
      );
      expect(result.selfRating).toBe(5);
      expect('managerRating' in result).toBe(false);
      expect('finalRating' in result).toBe(false);
      expect(result.resultsReleased).toBe(false);
    });

    it('rejects a manager evaluation from someone who is not the manager', async () => {
      const cycle = await cycleInSelfReview();
      await advance(cycle.id, 'MANAGER_REVIEW');
      await expect(
        service.submitManagerEvaluation(cycle.id, EMP, PEER, 'EMPLOYEE', { rating: 3 }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects a manager evaluation in the wrong stage', async () => {
      const cycle = await cycleInSelfReview();
      await expect(
        service.submitManagerEvaluation(cycle.id, EMP, MGR, 'MANAGER', { rating: 3 }, WS),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('hides results from the employee until release, then reveals them', async () => {
      const cycle = await cycleInSelfReview();
      await advance(cycle.id, 'MANAGER_REVIEW');
      await service.submitManagerEvaluation(
        cycle.id, EMP, MGR, 'MANAGER', { rating: 4, comments: 'strong' }, WS,
      );
      const before: any = await service.getEvaluation(cycle.id, EMP, EMP, 'EMPLOYEE', WS);
      expect(before.selfRating).toBeNull();
      expect('managerRating' in before).toBe(false);

      await advance(cycle.id, 'CALIBRATION');
      await service.calibrateEvaluation(
        cycle.id, EMP, HR, 'HR_ADMIN', { finalRating: 5, finalComments: 'panel' }, WS,
      );
      const duringCalibration: any = await service.getEvaluation(
        cycle.id, EMP, EMP, 'EMPLOYEE', WS,
      );
      expect('finalRating' in duringCalibration).toBe(false);

      await advance(cycle.id, 'RELEASED');
      const after: any = await service.getEvaluation(cycle.id, EMP, EMP, 'EMPLOYEE', WS);
      expect(after.managerRating).toBe(4);
      expect(after.managerComments).toBe('strong');
      expect(after.finalRating).toBe(5);
      expect(after.resultsReleased).toBe(true);
    });

    it('gives peers a 404 on each other’s evaluations, by id and in lists', async () => {
      const cycle = await cycleInSelfReview();
      await expect(
        service.getEvaluation(cycle.id, EMP, PEER, 'EMPLOYEE', WS),
      ).rejects.toBeInstanceOf(NotFoundException);
      const list = await service.listEvaluations(cycle.id, PEER, 'EMPLOYEE', WS);
      expect(list).toHaveLength(1);
      expect(list[0].userId).toBe(PEER);
    });

    it('lets a manager list and read only their direct reports (+ own row)', async () => {
      const cycle = await cycleInSelfReview();
      const list = await service.listEvaluations(cycle.id, MGR, 'MANAGER', WS);
      const ids = list.map((r: any) => r.userId).sort();
      expect(ids).toEqual([EMP, MGR, PEER].sort());
      await expect(
        service.getEvaluation(cycle.id, OTHER_MGR_EMP, MGR, 'MANAGER', WS),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('calibration', () => {
    it('is HR-only, CALIBRATION-stage-only, and audit-trailed', async () => {
      const cycle = await newCycle();
      await advance(cycle.id, 'SELF_REVIEW');
      await advance(cycle.id, 'MANAGER_REVIEW');
      await expect(
        service.calibrateEvaluation(cycle.id, EMP, HR, 'HR_ADMIN', { finalRating: 5 }, WS),
      ).rejects.toBeInstanceOf(BadRequestException);
      await advance(cycle.id, 'CALIBRATION');
      await expect(
        service.calibrateEvaluation(cycle.id, EMP, MGR, 'MANAGER', { finalRating: 5 }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const result: any = await service.calibrateEvaluation(
        cycle.id, EMP, HR, 'HR_ADMIN', { finalRating: 5 }, WS,
      );
      expect(result.finalRating).toBe(5);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PERFORMANCE_EVALUATION_CALIBRATED',
          workspaceId: WS,
        }),
      );
    });
  });

  describe('goals', () => {
    it('lets only HR create company goals', async () => {
      await expect(
        service.createGoal(EMP, 'EMPLOYEE', {
          level: 'COMPANY' as any, title: 'Grow revenue', period: '2026',
        }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const goal = await service.createGoal(HR, 'HR_ADMIN', {
        level: 'COMPANY' as any, title: 'Grow revenue', period: '2026',
      }, WS);
      expect(goal.level).toBe('COMPANY');
    });

    it('lets a manager create team goals only for their own team', async () => {
      await expect(
        service.createGoal(MGR, 'MANAGER', {
          level: 'TEAM' as any, title: 'Sales target', period: '2026-Q1', department: 'Sales',
        }, WS, 'Engineering', null),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const goal = await service.createGoal(MGR, 'MANAGER', {
        level: 'TEAM' as any, title: 'Ship faster', period: '2026-Q1', department: 'Engineering',
      }, WS, 'Engineering', null);
      expect(goal.department).toBe('Engineering');
    });

    it('lets employees create individual goals for themselves, not for peers', async () => {
      const own = await service.createGoal(EMP, 'EMPLOYEE', {
        level: 'INDIVIDUAL' as any, title: 'Learn Rust', period: '2026-Q1', ownerUserId: EMP,
      }, WS);
      expect(own.ownerUserId).toBe(EMP);
      await expect(
        service.createGoal(EMP, 'EMPLOYEE', {
          level: 'INDIVIDUAL' as any, title: 'Sneaky', period: '2026-Q1', ownerUserId: PEER,
        }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('hides a peer’s individual goal in lists and by id (404)', async () => {
      await service.createGoal(HR, 'HR_ADMIN', {
        level: 'COMPANY' as any, title: 'Company goal', period: '2026',
      }, WS);
      const peerGoal = await service.createGoal(PEER, 'EMPLOYEE', {
        level: 'INDIVIDUAL' as any, title: 'Peer goal', period: '2026-Q1', ownerUserId: PEER,
      }, WS);
      const list = await service.listGoals(EMP, 'EMPLOYEE', WS);
      const titles = list.map((g: any) => g.title);
      expect(titles).toContain('Company goal');
      expect(titles).not.toContain('Peer goal');
      await expect(
        service.getGoal(peerGoal.id, EMP, 'EMPLOYEE', WS),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.getGoal(peerGoal.id, EMP, 'EMPLOYEE', WS2),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('lets the owner update progress but not the goal definition', async () => {
      // HR created this goal for the employee: the owner reports progress
      // only; the definition stays with its creator/HR.
      const goal = await service.createGoal(HR, 'HR_ADMIN', {
        level: 'INDIVIDUAL' as any, title: 'Learn Rust', period: '2026-Q1',
        ownerUserId: EMP, targetValue: 10,
      }, WS);
      const progressed: any = await service.updateGoal(
        goal.id, EMP, 'EMPLOYEE', { currentValue: 4 }, WS,
      );
      expect(progressed.currentValue).toBe(4);
      await expect(
        service.updateGoal(goal.id, EMP, 'EMPLOYEE', { title: 'Renamed' }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets an employee fully manage a goal they created for themselves', async () => {
      const goal = await service.createGoal(EMP, 'EMPLOYEE', {
        level: 'INDIVIDUAL' as any, title: 'Learn Rust', period: '2026-Q1',
        ownerUserId: EMP, targetValue: 10,
      }, WS);
      const renamed: any = await service.updateGoal(
        goal.id, EMP, 'EMPLOYEE', { title: 'Learn Rust deeply' }, WS,
      );
      expect(renamed.title).toBe('Learn Rust deeply');
    });
  });

  describe('360 feedback', () => {
    async function cycleInSelfReview() {
      const cycle = await newCycle();
      await advance(cycle.id, 'SELF_REVIEW');
      return cycle;
    }

    it('creates a request from the subject’s manager and notifies the reviewer', async () => {
      const cycle = await cycleInSelfReview();
      const req: any = await service.requestFeedback(
        cycle.id, MGR, 'MANAGER',
        { subjectUserId: EMP, reviewerUserId: PEER }, WS,
      );
      expect(req.status).toBe('REQUESTED');
      expect(notifications.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: PEER,
          type: 'PERFORMANCE_FEEDBACK_REQUESTED',
          workspaceId: WS,
        }),
      );
      await expect(
        service.requestFeedback(cycle.id, MGR, 'MANAGER',
          { subjectUserId: EMP, reviewerUserId: PEER }, WS),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects self-review requests and requests from unrelated managers', async () => {
      const cycle = await cycleInSelfReview();
      await expect(
        service.requestFeedback(cycle.id, HR, 'HR_ADMIN',
          { subjectUserId: EMP, reviewerUserId: EMP }, WS),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.requestFeedback(cycle.id, MGR, 'MANAGER',
          { subjectUserId: OTHER_MGR_EMP, reviewerUserId: PEER }, WS),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('only the assigned reviewer can submit; a second submit conflicts', async () => {
      const cycle = await cycleInSelfReview();
      const req: any = await service.requestFeedback(
        cycle.id, MGR, 'MANAGER',
        { subjectUserId: EMP, reviewerUserId: PEER }, WS,
      );
      await expect(
        service.submitFeedback(req.id, EMP, { rating: 5 }, WS),
      ).rejects.toBeInstanceOf(NotFoundException);
      const submitted: any = await service.submitFeedback(
        req.id, PEER, { rating: 5, comments: 'great' }, WS,
      );
      expect(submitted.status).toBe('SUBMITTED');
      await expect(
        service.submitFeedback(req.id, PEER, { rating: 4 }, WS),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('shows submitted feedback to HR and the subject’s manager — never as the subject’s own list', async () => {
      const cycle = await cycleInSelfReview();
      const req: any = await service.requestFeedback(
        cycle.id, MGR, 'MANAGER',
        { subjectUserId: EMP, reviewerUserId: PEER }, WS,
      );
      await service.submitFeedback(req.id, PEER, { rating: 5 }, WS);
      const hrList = await service.listCycleFeedback(cycle.id, HR, 'HR_ADMIN', WS);
      expect(hrList).toHaveLength(1);
      const mgrList = await service.listCycleFeedback(cycle.id, MGR, 'MANAGER', WS);
      expect(mgrList).toHaveLength(1);
      // The subject has no reports, so the manager-scoped list is empty for them.
      const subjectList = await service.listCycleFeedback(cycle.id, EMP, 'EMPLOYEE', WS);
      expect(subjectList).toHaveLength(0);
      // The reviewer's own-requests list contains their submission only.
      const mine = await service.listMyFeedbackRequests(PEER, WS);
      expect(mine).toHaveLength(1);
      expect(mine[0].id).toBe(req.id);
    });
  });
});
