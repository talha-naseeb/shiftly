/**
 * Shift lateness & overtime calculation in the branch/workspace local timezone.
 */
export interface ShiftRule {
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  graceMinutes: number;
  overtimeThresholdMinutes: number;
}

function parseHhMm(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function getLocalMinutesOfDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export function calculateShiftLateMinutes(
  checkInAt: Date,
  timeZone: string,
  shift: ShiftRule,
): number {
  const checkInMin = getLocalMinutesOfDay(checkInAt, timeZone);
  const startMin = parseHhMm(shift.startTime);
  const diff = checkInMin - startMin;
  return diff > shift.graceMinutes ? diff - shift.graceMinutes : 0;
}

export function calculateShiftOvertimeMinutes(
  checkOutAt: Date,
  timeZone: string,
  shift: ShiftRule,
): number {
  const checkOutMin = getLocalMinutesOfDay(checkOutAt, timeZone);
  const endMin = parseHhMm(shift.endTime);
  const extra = checkOutMin - endMin;
  return extra >= shift.overtimeThresholdMinutes ? extra : 0;
}
