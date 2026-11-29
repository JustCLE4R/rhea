import { describe, expect, it } from 'vitest';
import { convertUnitValue, formatCleanNumber } from './logic';

describe('unit-converter logic', () => {
  it('returns empty formatted output for empty input and strips IEEE-754 noise', () => {
    expect(convertUnitValue('', 'length', 'm', 'ft')).toEqual({
      numeric: null,
      formatted: '',
      error: null,
    });
    expect(formatCleanNumber(0.1 + 0.2)).toBe('0.3');
    expect(convertUnitValue('abc', 'length', 'm', 'ft').error).toMatch(/valid finite number/i);
  });

  it('converts temperature (C/F/K), SI vs IEC data storage, and physical units accurately', () => {
    expect(convertUnitValue('100', 'temperature', 'c', 'f').formatted).toBe('212');
    expect(convertUnitValue('-40', 'temperature', 'c', 'f').formatted).toBe('-40');
    expect(convertUnitValue('0', 'temperature', 'c', 'k').formatted).toBe('273.15');

    // 1 GiB = 1024 MiB = 1,073,741,824 B = 1.073741824 GB (SI)
    expect(convertUnitValue('1', 'data', 'gib', 'mib').formatted).toBe('1024');
    expect(convertUnitValue('1', 'data', 'gib', 'gb').formatted).toBe('1.073741824');

    expect(convertUnitValue('1', 'length', 'in', 'cm').formatted).toBe('2.54');
  });
});
