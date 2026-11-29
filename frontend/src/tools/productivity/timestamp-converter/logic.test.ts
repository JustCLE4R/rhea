import { describe, expect, it } from 'vitest';
import {
  formatRelativeOffset,
  parseTimestampInput,
  wallTimeToEpochMs,
} from './logic';

describe('timestamp-converter logic', () => {
  const fixedNow = new Date('2026-03-15T12:00:00.000Z');

  it('returns null info and null error for empty input', () => {
    expect(parseTimestampInput('', 'auto', 'UTC', fixedNow)).toEqual({
      info: null,
      error: null,
    });
  });

  it('auto-detects Unix seconds vs milliseconds and parses ISO-8601 strings', () => {
    const sec = parseTimestampInput('1700000000', 'auto', 'UTC', fixedNow);
    expect(sec.error).toBeNull();
    expect(sec.info?.detectedUnit).toBe('seconds');
    expect(sec.info?.isoUtc).toBe('2023-11-14T22:13:20.000Z');

    const ms = parseTimestampInput('1700000000123', 'auto', 'UTC', fixedNow);
    expect(ms.info?.detectedUnit).toBe('milliseconds');
    expect(ms.info?.isoUtc).toBe('2023-11-14T22:13:20.123Z');

    const iso = parseTimestampInput('2026-03-15T19:00:00+07:00', 'auto', 'Asia/Jakarta', fixedNow);
    expect(iso.info?.epochSeconds).toBe(Math.floor(fixedNow.getTime() / 1000));
    expect(iso.info?.relativeText).toBe('just now');
    expect(iso.info?.zonedIsoOffset).toBe('2026-03-15T19:00:00+07:00');
  });

  it('converts wall-clock time across DST boundaries accurately and rejects malformed strings', () => {
    // 2026-07-01 10:00 in America/New_York is EDT (UTC-4) -> 14:00 UTC
    const edt = wallTimeToEpochMs('2026-07-01', '10:00:00', 'America/New_York');
    expect(edt.error).toBeNull();
    expect(new Date(edt.epochMs ?? 0).toISOString()).toBe('2026-07-01T14:00:00.000Z');

    // 2026-01-15 10:00 in America/New_York is EST (UTC-5) -> 15:00 UTC
    const est = wallTimeToEpochMs('2026-01-15', '10:00:00', 'America/New_York');
    expect(new Date(est.epochMs ?? 0).toISOString()).toBe('2026-01-15T15:00:00.000Z');

    expect(parseTimestampInput('not-a-timestamp', 'auto', 'UTC', fixedNow).error).toMatch(
      /Unrecognized timestamp/i,
    );
    expect(formatRelativeOffset(fixedNow.getTime() + 7200_000, fixedNow)).toBe('in 2 hours');
  });
});
