import { apiClient } from './client';

// Phase G — Performance Management API client.
// Mirrors employeesApi.ts: every call unwraps `.data` and rethrows the
// server's message as a plain Error for the shared Toast / StateNotice.

export type PerformanceCycleStatus =
  | 'DRAFT'
  | 'SELF_REVIEW'
  | 'MANAGER_REVIEW'
  | 'CALIBRATION'
  | 'RELEASED'
  | 'CLOSED';

export type PerformanceGoalLevel = 'COMPANY' | 'TEAM' | 'INDIVIDUAL';

export interface PerformanceCycle {
  id: string;
  name: string;
  periodStart: string;
  periodEnd: string;
  status: PerformanceCycleStatus;
  participantCount?: number;
  releasedAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface PerformanceEvaluation {
  id: string;
  cycleId: string;
  userId: string;
  employee?: {
    id: string;
    employeeId: string;
    fullName: string;
    department: string | null;
    jobTitle: string | null;
  };
  selfRating: number | null;
  selfComments: string | null;
  selfSubmittedAt: string | null;
  managerRating?: number | null;
  managerComments?: string | null;
  managerSubmittedAt?: string | null;
  finalRating?: number | null;
  finalComments?: string | null;
  resultsReleased: boolean;
}

export interface PerformanceGoal {
  id: string;
  level: PerformanceGoalLevel;
  title: string;
  description: string | null;
  target: string | null;
  targetValue: number | null;
  currentValue: number | null;
  unit: string | null;
  weight: number;
  period: string;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  owner?: { id: string; employeeId: string; fullName: string } | null;
  branch?: { id: string; name: string } | null;
  department: string | null;
  cycleId: string | null;
}

async function unwrap<T>(promise: Promise<{ data: T }>): Promise<T> {
  try {
    return (await promise).data;
  } catch (error: any) {
    const message = error?.response?.data?.message;
    throw new Error(Array.isArray(message) ? message.join(', ') : message || 'Request failed.');
  }
}

export function fetchPerformanceCycles() {
  return unwrap<PerformanceCycle[]>(apiClient.get('/performance/cycles'));
}

export function createPerformanceCycle(payload: {
  name: string;
  periodStart: string;
  periodEnd: string;
}) {
  return unwrap<PerformanceCycle>(apiClient.post('/performance/cycles', payload));
}

export function advancePerformanceCycle(id: string, toStatus: PerformanceCycleStatus) {
  return unwrap<PerformanceCycle>(
    apiClient.post(`/performance/cycles/${id}/advance`, { toStatus }),
  );
}

export function fetchCycleEvaluations(cycleId: string) {
  return unwrap<PerformanceEvaluation[]>(
    apiClient.get(`/performance/cycles/${cycleId}/evaluations`),
  );
}

export function calibrateEvaluation(
  cycleId: string,
  userId: string,
  payload: { finalRating: number; finalComments?: string },
) {
  return unwrap<PerformanceEvaluation>(
    apiClient.patch(
      `/performance/cycles/${cycleId}/evaluations/${userId}/calibrate`,
      payload,
    ),
  );
}

export function fetchPerformanceGoals() {
  return unwrap<PerformanceGoal[]>(apiClient.get('/performance/goals'));
}

export function createPerformanceGoal(payload: Record<string, unknown>) {
  return unwrap<PerformanceGoal>(apiClient.post('/performance/goals', payload));
}

/** The one legal next stage per status (mirrors the backend state machine). */
export const NEXT_CYCLE_STATUS: Record<PerformanceCycleStatus, PerformanceCycleStatus | null> = {
  DRAFT: 'SELF_REVIEW',
  SELF_REVIEW: 'MANAGER_REVIEW',
  MANAGER_REVIEW: 'CALIBRATION',
  CALIBRATION: 'RELEASED',
  RELEASED: 'CLOSED',
  CLOSED: null,
};
