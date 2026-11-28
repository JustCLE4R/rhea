import { describe, expect, it } from 'vitest';
import { CRON_PRESETS, analyzeCron, formatRun, joinCron, normalizeCron, splitCron, type CronOptions } from './logic';

const options: CronOptions = { now: new Date('2026-01-01T00:00:00Z'), timezone: 'UTC', use24Hour: true, count: 10 };
const iso = (dates: Date[]) => dates.map((date) => date.toISOString());

describe('analyzeCron', () => {
  it('describes and schedules a weekday expression', () => {
    const result = analyzeCron('0 9 * * 1-5', options);
    expect(result.error).toBeNull();
    expect(result.description).toBe('At 09:00, Monday through Friday');
    expect(result.nextRuns).toHaveLength(10);
    expect(iso(result.nextRuns.slice(0, 3))).toEqual([
      '2026-01-01T09:00:00.000Z',
      '2026-01-02T09:00:00.000Z',
      '2026-01-05T09:00:00.000Z',
    ]);
  });

  it('handles step values', () => {
    const result = analyzeCron('*/15 * * * *', { ...options, count: 3 });
    expect(result.description).toBe('Every 15 minutes');
    expect(iso(result.nextRuns)).toEqual(['2026-01-01T00:15:00.000Z', '2026-01-01T00:30:00.000Z', '2026-01-01T00:45:00.000Z']);
  });

  it('expands macros', () => {
    expect(analyzeCron('@daily', options).expression).toBe('0 0 * * *');
    expect(analyzeCron('@weekly', { ...options, count: 1 }).nextRuns[0]?.toISOString()).toBe('2026-01-04T00:00:00.000Z');
  });

  it('computes runs in a given time zone', () => {
    const result = analyzeCron('0 9 * * *', { ...options, timezone: 'America/New_York', count: 1 });
    expect(result.nextRuns[0]?.toISOString()).toBe('2026-01-01T14:00:00.000Z');
  });

  it('supports 12-hour descriptions', () => {
    expect(analyzeCron('30 14 * * *', { ...options, use24Hour: false }).description).toBe('At 02:30 PM');
  });

  it('accepts names for months and weekdays', () => {
    expect(analyzeCron('0 0 1 JAN MON', options).error).toBeNull();
  });

  it.each([
    ['* * * *', /Expected 5 fields.*found 4/],
    ['* * * * * *', /found 6/],
    ['61 * * * *', /61|range|minute/i],
    ['* 25 * * *', /25|range|hour/i],
    ['* * * 13 *', /13|range|month/i],
    ['abc * * * *', /.+/],
  ])('rejects %j', (expression, message) => {
    const result = analyzeCron(expression, options);
    expect(result.nextRuns).toEqual([]);
    expect(result.description).toBeNull();
    expect(result.error).toMatch(message);
  });

  it('returns nothing for empty input', () => {
    expect(analyzeCron('   ', options)).toEqual({ expression: '', description: null, nextRuns: [], error: null });
  });

  it('accepts every preset', () => {
    for (const preset of CRON_PRESETS) expect(analyzeCron(preset.expression, options).error).toBeNull();
  });
});

describe('helpers', () => {
  it('normalises whitespace and macros', () => {
    expect(normalizeCron('  0   9 *  * 1 ')).toBe('0 9 * * 1');
    expect(normalizeCron('@HOURLY')).toBe('0 * * * *');
  });

  it('splits into five fields, padding missing ones', () => {
    expect(splitCron('0 9 *')).toEqual(['0', '9', '*', '', '']);
    expect(splitCron('@monthly')).toEqual(['0', '0', '1', '*', '*']);
  });

  it('joins fields, defaulting blanks to *', () => {
    expect(joinCron(['0', ' ', '1', '', '*'])).toBe('0 * 1 * *');
  });

  it('formats run times in a time zone', () => {
    expect(formatRun(new Date('2026-01-05T09:00:00Z'), 'UTC', true)).toBe('Mon, Jan 5, 2026, 09:00');
    expect(formatRun(new Date('2026-01-05T21:00:00Z'), 'UTC', false)).toBe('Mon, Jan 5, 2026, 09:00 PM');
  });
});
