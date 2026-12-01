import { CopilotService } from './copilot.service';

describe('CopilotService', () => {
  const mockPrisma: any = {
    leaveRequest: { findMany: jest.fn(), count: jest.fn() },
    leaveBalance: { findMany: jest.fn() },
    reimbursementClaim: { count: jest.fn() },
    remoteWorkRequest: { count: jest.fn() },
    employeeDocument: { findMany: jest.fn() },
    payrollRun: { findFirst: jest.fn() },
    payslip: { findFirst: jest.fn() },
    shiftAssignment: { findFirst: jest.fn() },
    shift: { findFirst: jest.fn() },
  };

  const service = new CopilotService(mockPrisma);

  beforeEach(() => jest.clearAllMocks());

  it('scopes employee pending-approval queries to their own requests', async () => {
    mockPrisma.leaveRequest.count.mockResolvedValue(2);
    const res = await service.ask('How many pending approvals?', {
      id: 'emp-1',
      role: 'EMPLOYEE',
      workspaceId: 'ws-1',
    } as any);
    expect(res.intent).toBe('MY_PENDING_REQUESTS');
    expect(res.answer).toContain('2 pending leave');
    expect(mockPrisma.reimbursementClaim.count).not.toHaveBeenCalled();
  });

  it('aggregates pending approvals for HR_ADMIN scoped by workspaceId', async () => {
    mockPrisma.leaveRequest.count.mockResolvedValue(3);
    mockPrisma.reimbursementClaim.count.mockResolvedValue(2);
    mockPrisma.remoteWorkRequest.count.mockResolvedValue(1);

    const res = await service.ask('pending approvals', {
      id: 'hr-1',
      role: 'HR_ADMIN',
      workspaceId: 'ws-1',
    } as any);
    expect(res.intent).toBe('PENDING_APPROVALS');
    expect(res.answer).toContain('6 pending approval');
    expect(mockPrisma.leaveRequest.count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ workspaceId: 'ws-1' }) }),
    );
  });
});
