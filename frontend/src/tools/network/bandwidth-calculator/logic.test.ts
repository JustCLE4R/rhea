import { describe, expect, it } from 'vitest';
import { calculateTransferTime, formatDurationExact } from './logic';

describe('bandwidth-calculator logic', () => {
  it('distinguishes decimal (GB) vs binary (GiB) file sizes and applies protocol overhead', () => {
    // 1 GB (8,000,000,000 bits) at 1 Gbps (1,000,000,000 bps) with 0% overhead = exact 8.0 seconds
    const zeroOverheadDecimal = calculateTransferTime(1, 'GB', 1, 'Gbps', 0);
    expect(zeroOverheadDecimal.error).toBeNull();
    expect(zeroOverheadDecimal.data?.seconds).toBeCloseTo(8, 6);
    expect(zeroOverheadDecimal.data?.effectiveMegabytesPerSec).toBe(125);

    // 1 GiB (8,589,934,592 bits) at 1 Gbps with 0% overhead = 8.589934592 seconds
    const zeroOverheadBinary = calculateTransferTime(1, 'GiB', 1, 'Gbps', 0);
    expect(zeroOverheadBinary.data?.seconds).toBeCloseTo(8.589934592, 5);

    // 10% overhead slows effective rate to 900 Mbps -> 1 GB takes 8 / 0.9 = 8.888... s
    const withOverhead = calculateTransferTime(1, 'GB', 1, 'Gbps', 10);
    expect(withOverhead.data?.effectiveMegabitsPerSec).toBe(900);
    expect(withOverhead.data?.seconds).toBeCloseTo(8 / 0.9, 5);
    expect(withOverhead.data?.comparisonRows).toHaveLength(5);
  });

  it('formats durations from sub-millisecond to multi-day transfers', () => {
    expect(formatDurationExact(0)).toBe('0 s');
    expect(formatDurationExact(0.0002)).toBe('< 1 ms');
    expect(formatDurationExact(0.25)).toBe('250 ms');
    expect(formatDurationExact(90_061)).toBe('1d 1h 1m 1s');
  });

  it('rejects negative file sizes or zero/negative link speeds with actionable messages', () => {
    expect(calculateTransferTime(-5, 'GB', 100, 'Mbps', 5).error).toMatch(/non-negative file size/);
    expect(calculateTransferTime(10, 'GB', 0, 'Mbps', 5).error).toMatch(/greater than 0/);
  });
});
