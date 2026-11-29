import { describe, expect, it } from 'vitest';
import {
  calcPercentageChange,
  calcPercentOf,
  calcReversePercentage,
  calcWhatPercent,
} from './logic';

describe('percentage-calculator logic', () => {
  it('returns empty output and null error for blank fields', () => {
    expect(calcPercentOf('', '200')).toEqual({ value: null, formatted: '', error: null });
    expect(calcWhatPercent('50', '')).toEqual({ value: null, formatted: '', error: null });
  });

  it('computes all 4 percentage formulas accurately including negative numbers', () => {
    expect(calcPercentOf('15', '240').formatted).toBe('36');
    expect(calcWhatPercent('45', '180').formatted).toBe('25%');

    const inc = calcPercentageChange('80', '100');
    expect(inc.formatted).toBe('+25%');

    const negStart = calcPercentageChange('-50', '-25');
    expect(negStart.formatted).toBe('+50%');

    // $115 after +15% increase -> original was 100
    expect(calcReversePercentage('115', '15', 'increase').formatted).toBe('100');
    // $80 after 20% decrease -> original was 100
    expect(calcReversePercentage('80', '20', 'decrease').formatted).toBe('100');
  });

  it('guards zero denominators and 100% decrease with clear inline errors', () => {
    expect(calcWhatPercent('10', '0').error).toMatch(/Denominator \(Y\) cannot be zero/i);
    expect(calcPercentageChange('0', '50').error).toMatch(/Starting value \(X\) cannot be zero/i);
    expect(calcReversePercentage('0', '100', 'decrease').error).toMatch(/100% decrease/i);
  });
});
