import { describe, expect, it } from 'vitest';
import {
  amortizationScheduleToCsv,
  calculateCompoundGrowth,
  calculateLoanAmortization,
} from './logic';

describe('loan-calculator logic', () => {
  it('handles 0% interest loans cleanly and balances final amortization penny to 0', () => {
    const zeroRate = calculateLoanAmortization({
      principal: 12_000,
      annualRatePercent: 0,
      termYears: 1,
    });
    expect(zeroRate.error).toBeNull();
    expect(zeroRate.monthlyPayment).toBe(1000);
    expect(zeroRate.totalInterest).toBe(0);
    expect(zeroRate.totalPaid).toBe(12_000);
    expect(zeroRate.schedule).toHaveLength(12);
    expect(zeroRate.schedule[11]?.remainingBalance).toBe(0);

    const standard = calculateLoanAmortization({
      principal: 100_000,
      annualRatePercent: 6,
      termYears: 15,
    });
    expect(standard.error).toBeNull();
    expect(standard.monthlyPayment).toBeCloseTo(843.86, 2);
    expect(standard.schedule[standard.schedule.length - 1]?.remainingBalance).toBe(0);

    const csv = amortizationScheduleToCsv(zeroRate.schedule);
    expect(csv.split('\n')).toHaveLength(13);
  });

  it('computes compound interest across compounding frequencies and enforces term caps', () => {
    const res = calculateCompoundGrowth({
      principal: 10_000,
      monthlyContribution: 0,
      annualRatePercent: 10,
      frequency: 'annually',
      years: 2,
    });
    expect(res.error).toBeNull();
    expect(res.finalBalance).toBe(12_100);
    expect(res.totalInterest).toBe(2100);
    expect(res.yearlySchedule).toHaveLength(2);

    expect(
      calculateLoanAmortization({ principal: 1000, annualRatePercent: 5, termYears: 65 }).error,
    ).toMatch(/between 1 and 50 years/);
  });
});
