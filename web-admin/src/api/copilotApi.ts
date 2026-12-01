import { apiClient } from './client';

export interface CopilotCard {
  title: string;
  value: string;
  detail?: string;
}

export interface CopilotResponse {
  intent: string;
  answer: string;
  cards: CopilotCard[];
  suggestedActions: string[];
}

export interface ShiftItem {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  overtimeThresholdMinutes: number;
  isDefault: boolean;
  _count?: { assignments: number };
}

export interface EosbResult {
  country: 'SA' | 'AE';
  currency: 'SAR' | 'AED';
  yearsOfService: number;
  fullAward: number;
  payableAward: number;
  factor: number;
  ruleSummary: string;
}

export interface PayrollAnomalyReport {
  runId: string;
  period: string;
  anomalyCount: number;
  anomalies: Array<{
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    code: string;
    userId?: string;
    employeeName?: string;
    message: string;
  }>;
}

export interface ChecklistTask {
  id: string;
  flow: 'ONBOARDING' | 'OFFBOARDING';
  title: string;
  category: string;
  status: 'PENDING' | 'DONE';
}

export async function askCopilot(question: string): Promise<CopilotResponse> {
  const { data } = await apiClient.post<CopilotResponse>('/copilot/ask', { question });
  return data;
}

export async function listShifts(): Promise<ShiftItem[]> {
  const { data } = await apiClient.get<ShiftItem[]>('/attendance/shifts');
  return data;
}

export async function createShift(payload: {
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  overtimeThresholdMinutes: number;
  isDefault?: boolean;
}): Promise<ShiftItem> {
  const { data } = await apiClient.post<ShiftItem>('/attendance/shifts', payload);
  return data;
}

export async function assignShift(
  userId: string,
  shiftId: string,
  effectiveFrom?: string,
): Promise<{ id: string; userId: string; shiftId: string; shift?: ShiftItem }> {
  const { data } = await apiClient.post<{ id: string; userId: string; shiftId: string; shift?: ShiftItem }>(
    '/attendance/shifts/assign',
    {
      userId,
      shiftId,
      ...(effectiveFrom ? { effectiveFrom } : {}),
    },
  );
  return data;
}

export async function calculateEosb(payload: {
  country: 'SA' | 'AE';
  terminationType: 'RESIGNATION' | 'TERMINATION';
  basicSalary: number;
  totalMonthlyWage: number;
  yearsOfService: number;
}): Promise<EosbResult> {
  const { data } = await apiClient.post<EosbResult>('/payroll/eosb/calculate', payload);
  return data;
}

export async function auditPayrollAnomalies(runId: string): Promise<PayrollAnomalyReport> {
  const { data } = await apiClient.get<PayrollAnomalyReport>(`/payroll/runs/${runId}/anomalies`);
  return data;
}

export async function getEmployeeChecklist(userId: string): Promise<ChecklistTask[]> {
  const { data } = await apiClient.get<ChecklistTask[]>(`/employees/${userId}/checklist`);
  return data;
}

export async function addChecklistTask(
  userId: string,
  payload: {
    title: string;
    flow?: 'ONBOARDING' | 'OFFBOARDING';
    category?: 'DOCS' | 'IT' | 'HR' | 'FINANCE';
  },
): Promise<ChecklistTask> {
  const { data } = await apiClient.post<ChecklistTask>(
    `/employees/${userId}/checklist`,
    payload,
  );
  return data;
}

export async function toggleChecklistTask(
  userId: string,
  taskId: string,
  status: 'PENDING' | 'DONE',
): Promise<ChecklistTask> {
  const { data } = await apiClient.patch<ChecklistTask>(
    `/employees/${userId}/checklist/${taskId}`,
    { status },
  );
  return data;
}
