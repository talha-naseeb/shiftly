import { calculateSaudiGosi } from '../../common/utils/gosi.util';
import { calculateEosb } from '../../common/utils/statutory.util';
import { PAYROLL_RULE_SETS, resolvePayrollRuleSet } from './payroll-rules';

/**
 * Phase E — rules-engine guards. These tests pin (a) period resolution and
 * (b) that the versioned rule data cannot drift from the calculators that
 * implement it (gosi.util defaults and statutory.util EOSB bands). If a
 * future change edits one side only, this suite fails before money moves.
 */
describe('Payroll rules engine (Phase E)', () => {
  it('resolves the current SA version for historical, current and future periods', () => {
    expect(resolvePayrollRuleSet('2024-06').version).toBe('SA-2026.1');
    expect(resolvePayrollRuleSet('2026-11').version).toBe('SA-2026.1');
    expect(resolvePayrollRuleSet('2030-01').version).toBe('SA-2026.1');
  });

  it('rule sets are ordered and non-overlapping', () => {
    for (let i = 1; i < PAYROLL_RULE_SETS.length; i++) {
      const prev = PAYROLL_RULE_SETS[i - 1];
      const next = PAYROLL_RULE_SETS[i];
      expect(prev.effectiveToPeriod).not.toBeNull();
      expect(next.effectiveFromPeriod > (prev.effectiveToPeriod as string)).toBe(
        true,
      );
    }
  });

  it('the pinned GOSI rule data reproduces the calculator defaults exactly', () => {
    const rules = resolvePayrollRuleSet('2026-11');
    const viaRules = calculateSaudiGosi(10000, 2500, true, rules.gosi);
    const viaDefaults = calculateSaudiGosi(10000, 2500, true);
    expect(viaRules).toEqual(viaDefaults);
    const viaRulesNonSaudi = calculateSaudiGosi(8000, 2000, false, rules.gosi);
    const viaDefaultsNonSaudi = calculateSaudiGosi(8000, 2000, false);
    expect(viaRulesNonSaudi).toEqual(viaDefaultsNonSaudi);
    expect(rules.gosi.wageCapSar).toBe(45000);
  });

  it('the EOSB descriptor matches the statutory calculator bands (SA)', () => {
    const rules = resolvePayrollRuleSet('2026-11');
    const wage = 15000;
    // Accrual shape: 0.5 month/yr for the first five years, 1.0 after.
    const sevenYears = calculateEosb({
      country: 'SA',
      terminationType: 'TERMINATION',
      basicSalary: 10000,
      totalMonthlyWage: wage,
      yearsOfService: 7,
    });
    expect(sevenYears.fullAward).toBe(
      5 * wage * rules.eosb.firstFiveYearsMonthlyRate +
        2 * wage * rules.eosb.afterFiveYearsMonthlyRate,
    );
    // Resignation factors per band.
    const bandCases: Array<{ years: number; factor: number }> = [
      { years: 1.5, factor: 0 },
      { years: 3, factor: 1 / 3 },
      { years: 6, factor: 2 / 3 },
      { years: 12, factor: 1 },
    ];
    for (const { years, factor } of bandCases) {
      const band = rules.eosb.resignationBands.find(
        (b) =>
          years >= b.minYears && (b.maxYears === null || years < b.maxYears),
      );
      expect(band?.factor).toBe(factor);
      const result = calculateEosb({
        country: 'SA',
        terminationType: 'RESIGNATION',
        basicSalary: 10000,
        totalMonthlyWage: wage,
        yearsOfService: years,
      });
      expect(result.payableAward).toBeCloseTo(result.fullAward * factor, 2);
    }
  });

  it('the anomaly threshold stays at the historical 15% for the current version', () => {
    expect(resolvePayrollRuleSet('2026-11').anomalyNetPayVarianceThreshold).toBe(
      0.15,
    );
  });
});
