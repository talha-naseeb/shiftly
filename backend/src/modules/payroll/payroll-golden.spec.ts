import { createHash } from 'crypto';
import { PayrollService } from './payroll.service';
import { calculateSaudiGosi } from '../../common/utils/gosi.util';
import { calculateEosb } from '../../common/utils/statutory.util';

/**
 * PHASE E — GOLDEN-FILE TESTS (written BEFORE the god-service split and the
 * payroll rules engine, on purpose).
 *
 * These tests pin the CURRENT payroll outputs for a fixed, representative
 * dataset. They assert exact halala integers — not shapes, not ranges — so
 * any behavioural drift introduced by the Phase E refactor (service split,
 * versioned rules) fails loudly here instead of silently changing money.
 *
 * If a future change intentionally alters a value below, the change must be
 * a deliberate, reviewed payroll-rules change: update the expectation AND
 * record the new rule version in payroll-rules.ts in the same commit.
 *
 * Dataset (period 2026-11, workspace ws-golden):
 *  - EMP-001 Amina Saudi   — Saudi, mid salary, no adjustments.
 *  - EMP-002 Omar Saudi    — Saudi, basic + housing ABOVE the GOSI wage cap.
 *  - EMP-003 Ravi Kumar    — non-Saudi (2% employer-only GOSI), 2 days of
 *                            approved unpaid leave (Mon 2026-11-02 – Tue
 *                            2026-11-03, both SA working days), an overtime
 *                            entry with no fixed amount (Art. 107 formula),
 *                            a -100 SAR manual deduction and a +250 SAR
 *                            approved reimbursement claim.
 *  - EMP-004 Sara Saudi    — Saudi, +500 SAR manual bonus adjustment.
 */
describe('Payroll golden files (Phase E safety net)', () => {
  const WORKSPACE_ID = 'ws-golden';
  const PERIOD = '2026-11';

  const employees = [
    {
      id: 'u-saudi-1',
      employeeId: 'EMP-001',
      firstName: 'Amina',
      lastName: 'Saudi',
      department: 'Engineering',
      jobTitle: 'Senior Engineer',
      isSaudi: true,
      nationalId: '1234567890',
      iqamaNumber: null,
      iban: 'SA4420000001234567891234',
      basicSalarySar: 10000,
      housingAllowanceSar: 2500,
      transportAllowanceSar: 500,
      remoteLocation: null,
      branch: null,
    },
    {
      id: 'u-saudi-2',
      employeeId: 'EMP-002',
      firstName: 'Omar',
      lastName: 'Saudi',
      department: 'Executive',
      jobTitle: 'Director',
      isSaudi: true,
      nationalId: '1098765432',
      iqamaNumber: null,
      iban: 'SA4420000001234567891234',
      basicSalarySar: 50000,
      housingAllowanceSar: 10000,
      transportAllowanceSar: 0,
      remoteLocation: null,
      branch: null,
    },
    {
      id: 'u-nonsaudi-1',
      employeeId: 'EMP-003',
      firstName: 'Ravi',
      lastName: 'Kumar',
      department: 'Operations',
      jobTitle: 'Technician',
      isSaudi: false,
      nationalId: null,
      iqamaNumber: '2345678901',
      iban: 'SA4420000001234567891234',
      basicSalarySar: 8000,
      housingAllowanceSar: 2000,
      transportAllowanceSar: 1000,
      remoteLocation: null,
      branch: null,
    },
    {
      id: 'u-saudi-3',
      employeeId: 'EMP-004',
      firstName: 'Sara',
      lastName: 'Saudi',
      department: 'Support',
      jobTitle: 'Agent',
      isSaudi: true,
      nationalId: '1029384756',
      iqamaNumber: null,
      iban: 'SA4420000001234567891234',
      basicSalarySar: 6000,
      housingAllowanceSar: 1500,
      transportAllowanceSar: 0,
      remoteLocation: null,
      branch: null,
    },
  ];

  const adjustments = [
    {
      id: 'adj-ot-1',
      userId: 'u-nonsaudi-1',
      period: PERIOD,
      amountHalalas: 0,
      overtimeHours: 10,
      reason: 'Weekend coverage',
    },
    {
      id: 'adj-ded-1',
      userId: 'u-nonsaudi-1',
      period: PERIOD,
      amountHalalas: -10000,
      overtimeHours: 0,
      reason: 'Equipment damage',
    },
    {
      id: 'adj-bonus-1',
      userId: 'u-saudi-3',
      period: PERIOD,
      amountHalalas: 50000,
      overtimeHours: 0,
      reason: 'Performance bonus',
    },
  ];

  const claims = [
    {
      id: 'claim-1',
      userId: 'u-nonsaudi-1',
      period: PERIOD,
      status: 'APPROVED',
      category: 'TRAVEL',
      description: 'Client site taxi',
      amountHalalas: 25000,
    },
  ];

  const unpaidRequests = [
    {
      id: 'lr-1',
      userId: 'u-nonsaudi-1',
      startDate: new Date('2026-11-02T00:00:00.000Z'),
      endDate: new Date('2026-11-03T00:00:00.000Z'),
      isHalfDay: false,
    },
  ];

  function createService() {
    const captured: { upsertArgs?: any; createManyData?: any[] } = {};
    const tx = {
      payrollRun: {
        upsert: jest.fn(async (args: any) => {
          captured.upsertArgs = args;
          return { id: 'run-golden-1', ...args.create };
        }),
        findUniqueOrThrow: jest.fn(async () => ({
          id: 'run-golden-1',
          status: 'PREPARED',
          currency: 'SAR',
          preparedAt: new Date('2026-11-30T00:00:00.000Z'),
          reviewedAt: null,
          lockedAt: null,
          ...captured.upsertArgs.create,
          payslips: (captured.createManyData ?? []).map((p) => ({
            ...p,
            runId: 'run-golden-1',
          })),
        })),
      },
      payslip: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        createMany: jest.fn(async (args: any) => {
          captured.createManyData = args.data;
          return { count: args.data.length };
        }),
      },
      payrollAdjustment: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      reimbursementClaim: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
    };
    const prisma = {
      payrollRun: {
        findUnique: jest.fn(async () => null),
      },
      user: {
        findMany: jest.fn(async () => employees),
        findUnique: jest.fn(async () => ({
          ...employees[0],
          branch: { name: 'Riyadh HQ' },
        })),
      },
      companyHoliday: { findMany: jest.fn(async () => []) },
      payrollAdjustment: {
        findMany: jest.fn(async () => adjustments),
      },
      reimbursementClaim: {
        findMany: jest.fn(async () => claims),
      },
      leaveRequest: {
        findMany: jest.fn(async () => unpaidRequests),
      },
      payslip: {
        findFirst: jest.fn(async () => null),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any;
    const audit = { record: jest.fn(async () => undefined) } as any;
    return {
      service: new PayrollService(prisma, audit),
      prisma,
      captured,
    };
  }

  describe('GOSI — calculateSaudiGosi pinned outputs', () => {
    it('Saudi mid salary: 9.75% employee / 11.75% employer on basic + housing', () => {
      const r = calculateSaudiGosi(10000, 2500, true);
      expect(r.contributoryWageHalalas).toBe(1250000);
      expect(r.employeeShareHalalas).toBe(121875);
      expect(r.employerShareHalalas).toBe(146875);
      expect(r.totalGosiHalalas).toBe(268750);
      expect(r.rates).toEqual({ employeeRate: 0.0975, employerRate: 0.1175 });
    });

    it('Saudi above the 45,000 SAR wage cap: contributions are capped', () => {
      const r = calculateSaudiGosi(50000, 10000, true);
      expect(r.contributoryWageHalalas).toBe(4500000);
      expect(r.employeeShareHalalas).toBe(438750);
      expect(r.employerShareHalalas).toBe(528750);
    });

    it('Saudi exactly at the cap boundary (40,000 + 5,000)', () => {
      const r = calculateSaudiGosi(40000, 5000, true);
      expect(r.contributoryWageHalalas).toBe(4500000);
      expect(r.employeeShareHalalas).toBe(438750);
      expect(r.employerShareHalalas).toBe(528750);
    });

    it('Non-Saudi: employee pays 0, employer pays 2%', () => {
      const r = calculateSaudiGosi(8000, 2000, false);
      expect(r.contributoryWageHalalas).toBe(1000000);
      expect(r.employeeShareHalalas).toBe(0);
      expect(r.employerShareHalalas).toBe(20000);
      expect(r.rates).toEqual({ employeeRate: 0, employerRate: 0.02 });
    });

    it('Zero salary produces zero contributions', () => {
      const r = calculateSaudiGosi(0, 0, true);
      expect(r.contributoryWageHalalas).toBe(0);
      expect(r.employeeShareHalalas).toBe(0);
      expect(r.employerShareHalalas).toBe(0);
    });

    it('Halala rounding: 3,333.33 SAR basic rounds half-up per share', () => {
      const r = calculateSaudiGosi(3333.33, 0, true);
      expect(r.contributoryWageHalalas).toBe(333333);
      expect(r.employeeShareHalalas).toBe(32500);
      expect(r.employerShareHalalas).toBe(39167);
    });
  });

  describe('EOSB — calculateEosb pinned outputs (SA Art. 84-85, AE 33/2021)', () => {
    it('SA termination, 7 years, 15,000 SAR total wage: full award', () => {
      const r = calculateEosb({
        country: 'SA',
        terminationType: 'TERMINATION',
        basicSalary: 10000,
        totalMonthlyWage: 15000,
        yearsOfService: 7,
      });
      expect(r.fullAward).toBe(67500);
      expect(r.payableAward).toBe(67500);
      expect(r.factor).toBe(1);
    });

    it('SA resignation at 3 years pays one third', () => {
      const r = calculateEosb({
        country: 'SA',
        terminationType: 'RESIGNATION',
        basicSalary: 10000,
        totalMonthlyWage: 15000,
        yearsOfService: 3,
      });
      expect(r.fullAward).toBe(22500);
      expect(r.payableAward).toBe(7500);
      expect(r.factor).toBe(0.33);
    });

    it('SA resignation before 2 years pays nothing', () => {
      const r = calculateEosb({
        country: 'SA',
        terminationType: 'RESIGNATION',
        basicSalary: 10000,
        totalMonthlyWage: 15000,
        yearsOfService: 1.5,
      });
      expect(r.fullAward).toBe(11250);
      expect(r.payableAward).toBe(0);
      expect(r.factor).toBe(0);
    });

    it('SA resignation at 6 years pays two thirds', () => {
      const r = calculateEosb({
        country: 'SA',
        terminationType: 'RESIGNATION',
        basicSalary: 10000,
        totalMonthlyWage: 15000,
        yearsOfService: 6,
      });
      expect(r.fullAward).toBe(52500);
      expect(r.payableAward).toBe(35000);
      expect(r.factor).toBe(0.67);
    });

    it('SA resignation at 12 years pays the full award', () => {
      const r = calculateEosb({
        country: 'SA',
        terminationType: 'RESIGNATION',
        basicSalary: 10000,
        totalMonthlyWage: 15000,
        yearsOfService: 12,
      });
      expect(r.fullAward).toBe(142500);
      expect(r.payableAward).toBe(142500);
      expect(r.factor).toBe(1);
    });

    it('AE termination, 7 years: 21 days/yr then 30 days/yr of basic', () => {
      const r = calculateEosb({
        country: 'AE',
        terminationType: 'TERMINATION',
        basicSalary: 12000,
        totalMonthlyWage: 18000,
        yearsOfService: 7,
      });
      expect(r.fullAward).toBe(66000);
      expect(r.payableAward).toBe(66000);
    });

    it('AE award is capped at 24 months of total wage', () => {
      const r = calculateEosb({
        country: 'AE',
        terminationType: 'TERMINATION',
        basicSalary: 30000,
        totalMonthlyWage: 30000,
        yearsOfService: 40,
      });
      expect(r.fullAward).toBe(720000);
      expect(r.payableAward).toBe(720000);
    });
  });

  describe('Full run — preparePayrollRun golden totals (mixed cases)', () => {
    it('pins every payslip and run total for the fixed dataset', async () => {
      const { service, captured } = createService();
      const response = await service.preparePayrollRun(
        PERIOD,
        'actor-1',
        undefined,
        WORKSPACE_ID,
      );

      // Run totals (exact halalas).
      expect(response.totalEmployees).toBe(4);
      expect(response.totals.totalBasicHalalas).toBe(7400000);
      expect(response.totals.totalHousingHalalas).toBe(1600000);
      expect(response.totals.totalTransportHalalas).toBe(150000);
      expect(response.totals.totalOvertimeSar).toBe(500);
      expect(response.totals.totalAdjustmentsSar).toBe(650);
      expect(response.totals.totalGrossHalalas).toBe(9265000);
      expect(response.totals.totalUnpaidLeaveHalalas).toBe(53334);
      expect(response.totals.totalGosiEmployeeHalalas).toBe(633750);
      expect(response.totals.totalGosiEmployerHalalas).toBe(783750);
      expect(response.totals.totalNetHalalas).toBe(8577916);
      expect(response.totals.totalNetDisbursedSar).toBe(85779.16);

      // The statutory policy snapshot recorded on the run, including the
      // Phase E rule-version pin.
      expect(captured.upsertArgs.create.gosiPolicyJson).toEqual(
        expect.objectContaining({
          ruleVersion: 'SA-2026.1',
          saudiEmployeeRate: 0.0975,
          saudiEmployerRate: 0.1175,
          nonSaudiEmployerRate: 0.02,
          wageCapSar: 45000,
          roundingPolicy: 'HALF_UP_HALALA_INT',
          dailyRatePolicy: 'BASIC_DIV_30',
        }),
      );
      expect(response.ruleVersion).toBe('SA-2026.1');

      const byUser = new Map(
        (captured.createManyData ?? []).map((p: any) => [p.userId, p]),
      );

      // EMP-001 — plain Saudi payslip.
      const amina = byUser.get('u-saudi-1');
      expect(amina.gosiContributoryHalalas).toBe(1250000);
      expect(amina.gosiEmployeeHalalas).toBe(121875);
      expect(amina.gosiEmployerHalalas).toBe(146875);
      expect(amina.grossSalaryHalalas).toBe(1300000);
      expect(amina.netSalaryHalalas).toBe(1178125);

      // EMP-002 — GOSI wage cap applies.
      const omar = byUser.get('u-saudi-2');
      expect(omar.gosiContributoryHalalas).toBe(4500000);
      expect(omar.gosiEmployeeHalalas).toBe(438750);
      expect(omar.gosiEmployerHalalas).toBe(528750);
      expect(omar.netSalaryHalalas).toBe(5561250);

      // EMP-003 — non-Saudi: unpaid leave, overtime formula, deduction, claim.
      const ravi = byUser.get('u-nonsaudi-1');
      expect(ravi.gosiEmployeeHalalas).toBe(0);
      expect(ravi.gosiEmployerHalalas).toBe(20000);
      expect(ravi.unpaidLeaveDays).toBe(2);
      // Daily rate = round(800,000 / 30) = 26,667 halalas; x 2 days.
      expect(ravi.unpaidLeaveDeductionHalalas).toBe(53334);
      // Overtime = round(800,000 / 240 x 1.5 x 10h) = 50,000 halalas.
      expect(ravi.overtimeHalalas).toBe(50000);
      // Manual adjustments = -10,000 deduction + 25,000 claim = +15,000.
      expect(ravi.adjustmentsHalalas).toBe(15000);
      expect(ravi.breakdownJson.reimbursementsHalalas).toBe(25000);
      expect(ravi.breakdownJson.ruleVersion).toBe('SA-2026.1');
      expect(ravi.grossSalaryHalalas).toBe(1165000);
      expect(ravi.totalDeductionsHalalas).toBe(53334);
      expect(ravi.netSalaryHalalas).toBe(1111666);

      // EMP-004 — Saudi with a +500 SAR bonus.
      const sara = byUser.get('u-saudi-3');
      expect(sara.gosiEmployeeHalalas).toBe(73125);
      expect(sara.gosiEmployerHalalas).toBe(88125);
      expect(sara.adjustmentsHalalas).toBe(50000);
      expect(sara.netSalaryHalalas).toBe(726875);
    });

    it('pins the live payslip preview (no snapshot) for the same employee', async () => {
      const { service, prisma } = createService();
      prisma.leaveRequest.findMany.mockResolvedValue([]);
      prisma.payrollAdjustment.findMany.mockResolvedValue([]);
      prisma.reimbursementClaim.findMany.mockResolvedValue([]);

      const preview = await service.getMyPayslip('u-saudi-1', PERIOD);
      expect(preview.runStatus).toBe('LIVE_PREVIEW');
      expect(preview.earnings.grossSalaryHalalas).toBe(1300000);
      expect(preview.deductions.gosiEmployeeShareHalalas).toBe(121875);
      expect(preview.netSalaryHalalas).toBe(1178125);
      expect(preview.employerContributions.gosiEmployerShareHalalas).toBe(146875);
    });
  });

  describe('WPS export — golden CSV for the fixed dataset', () => {
    it('pins the exact Mudad CSV bytes and reconciliation totals', async () => {
      const { service, prisma } = createService();
      const wpsCreate = jest.fn(async () => ({ id: 'wps-1' }));
      (prisma as any).payrollWpsExport = { create: wpsCreate };
      prisma.payrollRun.findUnique.mockResolvedValue({
        id: 'run-golden-1',
        workspaceId: WORKSPACE_ID,
        period: PERIOD,
        status: 'PREPARED',
        totalNetHalalas: 1178125 + 1111666,
        payslips: [
          {
            userId: 'u-saudi-1',
            employeeIdSnapshot: 'EMP-001',
            employeeNameSnapshot: 'Amina Saudi',
            isSaudiSnapshot: true,
            nationalOrIqamaIdSnapshot: '1234567890',
            ibanSnapshot: 'SA4420000001234567891234',
            basicSalaryHalalas: 1000000,
            housingAllowanceHalalas: 250000,
            transportAllowanceHalalas: 50000,
            overtimeHalalas: 0,
            adjustmentsHalalas: 0,
            unpaidLeaveDeductionHalalas: 0,
            gosiEmployeeHalalas: 121875,
            netSalaryHalalas: 1178125,
          },
          {
            userId: 'u-nonsaudi-1',
            employeeIdSnapshot: 'EMP-003',
            employeeNameSnapshot: 'Ravi Kumar',
            isSaudiSnapshot: false,
            nationalOrIqamaIdSnapshot: '2345678901',
            ibanSnapshot: 'SA4420000001234567891234',
            basicSalaryHalalas: 800000,
            housingAllowanceHalalas: 200000,
            transportAllowanceHalalas: 100000,
            overtimeHalalas: 50000,
            adjustmentsHalalas: 15000,
            unpaidLeaveDeductionHalalas: 53334,
            gosiEmployeeHalalas: 0,
            netSalaryHalalas: 1111666,
          },
        ],
      });

      const csv = await service.generateMudadWpsFile(
        PERIOD,
        'actor-1',
        WORKSPACE_ID,
      );

      const expected = [
        'RECORD_TYPE,EMPLOYEE_ID,NATIONAL_OR_IQAMA_ID,IBAN,NAME,BASIC_SALARY,HOUSING_ALLOWANCE,OTHER_ALLOWANCE,UNPAID_LEAVE_DEDUCTION,DEDUCTIONS_GOSI,NET_SALARY,CURRENCY',
        'WPS,EMP-001,1234567890,SA4420000001234567891234,"Amina Saudi",10000.00,2500.00,500.00,0.00,1218.75,11781.25,SAR',
        'WPS,EMP-003,2345678901,SA4420000001234567891234,"Ravi Kumar",8000.00,2000.00,1650.00,533.34,0.00,11116.66,SAR',
      ].join('\n');
      expect(csv).toBe(expected);
      expect(wpsCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          runId: 'run-golden-1',
          period: PERIOD,
          rowCount: 2,
          totalNetHalalas: 2289791,
          csvSha256: createHash('sha256').update(expected, 'utf8').digest('hex'),
        }),
      });
    });
  });
});
