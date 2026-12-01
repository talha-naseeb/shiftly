import {
  calculateShiftLateMinutes,
  calculateShiftOvertimeMinutes,
} from './shift.util';

describe('shift.util', () => {
  const shift = {
    startTime: '09:00',
    endTime: '17:00',
    graceMinutes: 15,
    overtimeThresholdMinutes: 30,
  };

  it('returns 0 late minutes within grace period in Asia/Riyadh', () => {
    // 09:10 Riyadh = 06:10 UTC
    const checkIn = new Date('2026-11-10T06:10:00Z');
    expect(calculateShiftLateMinutes(checkIn, 'Asia/Riyadh', shift)).toBe(0);
  });

  it('calculates late minutes beyond grace period', () => {
    // 09:35 Riyadh = 06:35 UTC -> 35 - 15 = 20
    const checkIn = new Date('2026-11-10T06:35:00Z');
    expect(calculateShiftLateMinutes(checkIn, 'Asia/Riyadh', shift)).toBe(20);
  });

  it('returns 0 overtime below threshold and full extra minutes at/above threshold', () => {
    // 17:20 Riyadh = 14:20 UTC (< 30m threshold)
    expect(
      calculateShiftOvertimeMinutes(new Date('2026-11-10T14:20:00Z'), 'Asia/Riyadh', shift),
    ).toBe(0);
    // 18:00 Riyadh = 15:00 UTC (60m >= 30m threshold)
    expect(
      calculateShiftOvertimeMinutes(new Date('2026-11-10T15:00:00Z'), 'Asia/Riyadh', shift),
    ).toBe(60);
  });
});
