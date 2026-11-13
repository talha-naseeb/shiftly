/**
 * KSA (Saudi Labor Law Art. 84-85) and UAE (Federal Decree-Law No. 33/2021)
 * End-of-Service Benefits (EOSB) and Social Insurance (GOSI / GPSSA) calculators.
 */

export type StatutoryCountry = 'SA' | 'AE';
export type TerminationType = 'RESIGNATION' | 'TERMINATION';

export interface EosbInput {
  country: StatutoryCountry;
  terminationType: TerminationType;
  basicSalary: number;
  totalMonthlyWage: number;
  yearsOfService: number;
}

export interface EosbResult {
  country: StatutoryCountry;
  currency: 'SAR' | 'AED';
  yearsOfService: number;
  fullAward: number;
  payableAward: number;
  factor: number;
  ruleSummary: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculateEosb(input: EosbInput): EosbResult {
  const years = Math.max(0, input.yearsOfService);
  const firstFive = Math.min(years, 5);
  const remaining = Math.max(0, years - 5);

  if (input.country === 'SA') {
    const base = Math.max(0, input.totalMonthlyWage);
    const fullAward = firstFive * (base * 0.5) + remaining * base;
    let factor = 1;
    if (input.terminationType === 'RESIGNATION') {
      if (years < 2) factor = 0;
      else if (years < 5) factor = 1 / 3;
      else if (years < 10) factor = 2 / 3;
      else factor = 1;
    }
    return {
      country: 'SA',
      currency: 'SAR',
      yearsOfService: round2(years),
      fullAward: round2(fullAward),
      payableAward: round2(fullAward * factor),
      factor: round2(factor),
      ruleSummary:
        'KSA Labor Law Art. 84-85: 0.5 mo/yr (yrs 1-5) + 1.0 mo/yr (5+); resignation scaled <2y=0, 2-5y=1/3, 5-10y=2/3, 10y+=100%.',
    };
  }

  // UAE Federal Decree-Law No. 33/2021: 21 days basic/yr (1-5y), 30 days/yr (5y+), capped at 2 years total wage
  const basic = Math.max(0, input.basicSalary);
  const dailyBasic = basic / 30;
  const rawAward = firstFive * (21 * dailyBasic) + remaining * (30 * dailyBasic);
  const cap = Math.max(0, input.totalMonthlyWage) * 24;
  const capped = cap > 0 ? Math.min(rawAward, cap) : rawAward;

  return {
    country: 'AE',
    currency: 'AED',
    yearsOfService: round2(years),
    fullAward: round2(capped),
    payableAward: round2(capped),
    factor: 1,
    ruleSummary:
      'UAE Decree-Law 33/2021: 21 days basic/yr (yrs 1-5) + 30 days/yr (5+); capped at 24 months total wage; no resignation reduction.',
  };
}

export interface SocialInsuranceInput {
  country: StatutoryCountry;
  isNational: boolean;
  basicSalary: number;
  housingAllowance: number;
}

export interface SocialInsuranceResult {
  country: StatutoryCountry;
  contributableWage: number;
  employeeContribution: number;
  employerContribution: number;
  program: 'GOSI' | 'GPSSA';
}

export function calculateStatutorySocialInsurance(
  input: SocialInsuranceInput,
): SocialInsuranceResult {
  const gross = Math.max(0, input.basicSalary) + Math.max(0, input.housingAllowance);

  if (input.country === 'SA') {
    const capped = Math.min(gross, 45_000);
    return {
      country: 'SA',
      program: 'GOSI',
      contributableWage: round2(capped),
      employeeContribution: round2(input.isNational ? capped * 0.0975 : 0),
      employerContribution: round2(capped * (input.isNational ? 0.1175 : 0.02)),
    };
  }

  // UAE GPSSA (applicable to UAE/GCC nationals; 5% employee, 12.5% employer private sector standard, 50k cap)
  const capped = Math.min(gross, 50_000);
  return {
    country: 'AE',
    program: 'GPSSA',
    contributableWage: round2(capped),
    employeeContribution: round2(input.isNational ? capped * 0.05 : 0),
    employerContribution: round2(input.isNational ? capped * 0.125 : 0),
  };
}
