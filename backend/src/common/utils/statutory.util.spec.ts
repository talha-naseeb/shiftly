import {
  calculateEosb,
  calculateStatutorySocialInsurance,
} from './statutory.util';

describe('statutory.util (KSA & UAE)', () => {
  it('computes KSA resignation EOSB with 1/3 factor between 2 and 5 years', () => {
    const res = calculateEosb({
      country: 'SA',
      terminationType: 'RESIGNATION',
      basicSalary: 8000,
      totalMonthlyWage: 12000,
      yearsOfService: 3,
    });
    // 3 * 0.5 * 12000 = 18000 full; 1/3 = 6000
    expect(res.fullAward).toBe(18000);
    expect(res.payableAward).toBe(6000);
  });

  it('computes KSA termination EOSB at 100% for 7 years', () => {
    const res = calculateEosb({
      country: 'SA',
      terminationType: 'TERMINATION',
      basicSalary: 8000,
      totalMonthlyWage: 10000,
      yearsOfService: 7,
    });
    // 5*5000 + 2*10000 = 45000
    expect(res.payableAward).toBe(45000);
  });

  it('computes UAE EOSB based on 21/30 days basic and caps at 24 months total wage', () => {
    const res = calculateEosb({
      country: 'AE',
      terminationType: 'RESIGNATION',
      basicSalary: 9000,
      totalMonthlyWage: 12000,
      yearsOfService: 6,
    });
    // 5 * (21 * 300) + 1 * (30 * 300) = 31500 + 9000 = 40500
    expect(res.payableAward).toBe(40500);
  });

  it('computes GOSI (SA) and GPSSA (AE) contributions', () => {
    const sa = calculateStatutorySocialInsurance({
      country: 'SA',
      isNational: true,
      basicSalary: 10000,
      housingAllowance: 2500,
    });
    expect(sa.employeeContribution).toBe(1218.75);
    expect(sa.employerContribution).toBe(1468.75);

    const ae = calculateStatutorySocialInsurance({
      country: 'AE',
      isNational: true,
      basicSalary: 10000,
      housingAllowance: 2000,
    });
    expect(ae.employeeContribution).toBe(600);
    expect(ae.employerContribution).toBe(1500);
  });
});
