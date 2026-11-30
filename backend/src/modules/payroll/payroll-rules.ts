/**
 * Phase E — Versioned payroll rules engine (Saudi Arabia).
 *
 * Statutory payroll parameters (GOSI rates and wage cap, overtime formula,
 * unpaid-leave daily-rate basis, EOSB accrual parameters, anomaly
 * thresholds) live here as DATA, versioned by effective period, instead of
 * being hard-coded inside PayrollService. Every prepared payroll run
 * resolves the rule set for its period and pins `ruleVersion` (plus the
 * full GOSI snapshot) onto the run's `gosiPolicyJson`, so a historical run
 * can always be re-derived and audited against the exact rules that
 * produced it.
 *
 * Why code tables and not a database table (deliberate, Phase E report):
 * there is exactly one statutory country in production today (SA), rates
 * change at most once a year, and a rate change SHOULD go through the same
 * review + golden-test + gate discipline as any other money change. A DB
 * table would add an admin write surface, seeding, and cache invalidation
 * for no current benefit. If a second country or self-serve rate editing
 * is ever needed, this module's shape maps 1:1 onto a table.
 *
 * Adding a future rule change = append a NEW entry with a new version and
 * an `effectiveFromPeriod`; never edit a version that existing runs have
 * pinned. The golden spec (payroll-golden.spec.ts) pins the outputs of the
 * current version; payroll-rules.spec.ts pins resolution + drift guards.
 */

export interface PayrollRuleSet {
  /** Immutable version identifier, pinned onto every run prepared under it. */
  version: string;
  country: 'SA';
  /** First payroll period (YYYY-MM) this version applies to, inclusive. */
  effectiveFromPeriod: string;
  /** Last payroll period (YYYY-MM) this version applies to, or null = open-ended. */
  effectiveToPeriod: string | null;
  gosi: {
    saudiEmployeeRate: number;
    saudiEmployerRate: number;
    nonSaudiEmployerRate: number;
    wageCapSar: number;
  };
  /** Saudi Labor Law Art. 107: hourly basic = basic / 240, paid at 1.5x. */
  overtimeHourlyDivisor: number;
  overtimeMultiplier: number;
  /** Unpaid-leave deduction basis: daily rate = basic salary / 30 days. */
  unpaidLeaveDailyRateDivisor: number;
  /**
   * EOSB accrual parameters (KSA Labor Law Art. 84-85). These DESCRIBE the
   * parameters implemented by calculateEosb in common/utils/statutory.util
   * (shared with the AE rules); payroll-rules.spec.ts asserts the two never
   * drift apart.
   */
  eosb: {
    firstFiveYearsMonthlyRate: number;
    afterFiveYearsMonthlyRate: number;
    resignationBands: Array<{
      minYears: number;
      maxYears: number | null;
      factor: number;
    }>;
  };
  /** Net-pay swing vs the previous payslip that the anomaly audit flags. */
  anomalyNetPayVarianceThreshold: number;
}

export const PAYROLL_RULE_SETS: PayrollRuleSet[] = [
  {
    version: 'SA-2026.1',
    country: 'SA',
    // Covers every historical run: these are the rates the codebase has
    // applied since payroll shipped (previously hard-coded defaults in
    // gosi.util.ts / configuration.ts).
    effectiveFromPeriod: '2000-01',
    effectiveToPeriod: null,
    gosi: {
      saudiEmployeeRate: 0.0975,
      saudiEmployerRate: 0.1175,
      nonSaudiEmployerRate: 0.02,
      wageCapSar: 45000,
    },
    overtimeHourlyDivisor: 240,
    overtimeMultiplier: 1.5,
    unpaidLeaveDailyRateDivisor: 30,
    eosb: {
      firstFiveYearsMonthlyRate: 0.5,
      afterFiveYearsMonthlyRate: 1.0,
      resignationBands: [
        { minYears: 0, maxYears: 2, factor: 0 },
        { minYears: 2, maxYears: 5, factor: 1 / 3 },
        { minYears: 5, maxYears: 10, factor: 2 / 3 },
        { minYears: 10, maxYears: null, factor: 1 },
      ],
    },
    anomalyNetPayVarianceThreshold: 0.15,
  },
];

/**
 * Resolves the rule set in force for a payroll period (YYYY-MM). Periods
 * compare lexicographically, which is correct for zero-padded YYYY-MM.
 * Throws when no version covers the period — preparing a run under unknown
 * rules must fail loudly, never fall back to a silent default.
 */
export function resolvePayrollRuleSet(period: string): PayrollRuleSet {
  const match = PAYROLL_RULE_SETS.find(
    (rules) =>
      period >= rules.effectiveFromPeriod &&
      (rules.effectiveToPeriod === null || period <= rules.effectiveToPeriod),
  );
  if (!match) {
    throw new Error(
      `No payroll rule set covers period "${period}". Add a versioned entry to PAYROLL_RULE_SETS before preparing that period.`,
    );
  }
  return match;
}
