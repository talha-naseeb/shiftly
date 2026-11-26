import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiClient } from '../api/client';
import {
  addChecklistTask,
  askCopilot,
  assignShift,
  auditPayrollAnomalies,
  calculateEosb,
  listShifts,
} from '../api/copilotApi';

describe('copilotApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('posts question to /copilot/ask', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: { intent: 'WHOS_OFF', answer: '0 away', cards: [], suggestedActions: [] },
    } as any);
    const res = await askCopilot('Who is off today?');
    expect(postSpy).toHaveBeenCalledWith('/copilot/ask', { question: 'Who is off today?' });
    expect(res.intent).toBe('WHOS_OFF');
  });

  it('calls shifts, eosb, and payroll anomaly endpoints', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] } as any);
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { payableAward: 45000 } } as any);

    await listShifts();
    expect(getSpy).toHaveBeenCalledWith('/attendance/shifts');

    await auditPayrollAnomalies('run-1');
    expect(getSpy).toHaveBeenCalledWith('/payroll/runs/run-1/anomalies');

    const eosb = await calculateEosb({
      country: 'SA',
      terminationType: 'TERMINATION',
      basicSalary: 8000,
      totalMonthlyWage: 10000,
      yearsOfService: 7,
    });
    expect(postSpy).toHaveBeenCalledWith('/payroll/eosb/calculate', expect.objectContaining({ country: 'SA' }));
    expect(eosb.payableAward).toBe(45000);

    await assignShift('user-1', 'shift-1');
    expect(postSpy).toHaveBeenCalledWith('/attendance/shifts/assign', {
      userId: 'user-1',
      shiftId: 'shift-1',
    });

    await addChecklistTask('user-1', {
      title: 'Issue access badge',
      flow: 'ONBOARDING',
      category: 'HR',
    });
    expect(postSpy).toHaveBeenCalledWith('/employees/user-1/checklist', {
      title: 'Issue access badge',
      flow: 'ONBOARDING',
      category: 'HR',
    });
  });
});
