import { describe, expect, it } from 'vitest';
import {
  addSubtractFromDate,
  calculateDateDifference,
  calculateExactAge,
  parseIsoDateUtc,
} from './logic';

describe('date-calculator logic', () => {
  it('validates leap years (2024-02-29 valid, 2025-02-29 invalid) and empty inputs', () => {
    expect(parseIsoDateUtc('').error).toBeNull();
    expect(parseIsoDateUtc('2024-02-29').error).toBeNull();
    expect(parseIsoDateUtc('2025-02-29').error).toMatch(/at most 28 days/);
  });

  it('computes exact calendar Y/M/D difference and business days accurately', () => {
    const diff = calculateDateDifference('2024-01-31', '2025-03-02');
    expect(diff?.error).toBeNull();
    expect(diff?.years).toBe(1);
    expect(diff?.months).toBe(1);
    expect(diff?.days).toBe(2);

    // Mon 2026-03-02 -> Sat 2026-03-07 has 5 business days
    const week = calculateDateDifference('2026-03-02', '2026-03-07');
    expect(week?.businessDays).toBe(5);
  });

  it('adds/subtracts months with leap-year clamping and business days skipping weekends', () => {
    const leapAdd = addSubtractFromDate('2024-01-31', 'add', 1, 'months');
    expect(leapAdd?.resultIso).toBe('2024-02-29');

    const nonLeapAdd = addSubtractFromDate('2025-01-31', 'add', 1, 'months');
    expect(nonLeapAdd?.resultIso).toBe('2025-02-28');

    // Friday 2026-03-06 + 1 business day = Monday 2026-03-09
    const biz = addSubtractFromDate('2026-03-06', 'add', 1, 'business-days');
    expect(biz?.resultIso).toBe('2026-03-09');
  });

  it('calculates exact age and next birthday countdown including Feb 29 leap-day births', () => {
    const now = new Date('2026-03-01T00:00:00.000Z');
    const age = calculateExactAge('2000-02-29', now);
    expect(age?.error).toBeNull();
    expect(age?.years).toBe(26);
    expect(age?.nextBirthdayIso).toBe('2027-02-28');
  });
});
