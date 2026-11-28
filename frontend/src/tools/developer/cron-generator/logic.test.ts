import { describe, expect, it } from 'vitest';
import {
  CRON_PRESETS,
  analyzeCron,
  formatRun,
  joinCron,
  normalizeCron,
  sanitizeCronExpressionInput,
  sanitizeCronFieldInput,
  splitCron,
  type CronOptions,
} from './logic';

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

describe('sanitizeCronFieldInput', () => {
  it('resets empty input to * and replaces * when typing a new digit', () => {
    // Deleting '5' -> '' transforms into '*'
    expect(sanitizeCronFieldInput('', 'minute', '5')).toBe('*');
    // Typing '3' after '*' (cursor at end -> '*3', or cursor at start -> '3*') replaces '*'
    expect(sanitizeCronFieldInput('*3', 'minute', '*')).toBe('3');
    expect(sanitizeCronFieldInput('3*', 'minute', '*')).toBe('3');
    // Pasting '15' over '*' -> '15'
    expect(sanitizeCronFieldInput('*15', 'minute', '*')).toBe('15');
  });

  it('preserves */ when typing step expressions like */15', () => {
    expect(sanitizeCronFieldInput('*/', 'minute', '*')).toBe('*/');
    expect(sanitizeCronFieldInput('*/1', 'minute', '*/')).toBe('*/1');
    expect(sanitizeCronFieldInput('*/15', 'minute', '*/1')).toBe('*/15');
  });

  it('blocks letters and invalid symbols in numeric-only fields (minute, hour, dayOfMonth)', () => {
    expect(sanitizeCronFieldInput('*a', 'minute', '*')).toBeNull();
    expect(sanitizeCronFieldInput('5a', 'minute', '5')).toBeNull();
    expect(sanitizeCronFieldInput('abc', 'hour', '*')).toBeNull();
    expect(sanitizeCronFieldInput('JAN', 'dayOfMonth', '*')).toBeNull();
    expect(sanitizeCronFieldInput('5$', 'minute', '5')).toBeNull();
  });

  it('enforces per-field numeric bounds while allowing valid ranges and lists', () => {
    expect(sanitizeCronFieldInput('59', 'minute', '5')).toBe('59');
    expect(sanitizeCronFieldInput('60', 'minute', '6')).toBeNull();
    expect(sanitizeCronFieldInput('23', 'hour', '2')).toBe('23');
    expect(sanitizeCronFieldInput('24', 'hour', '2')).toBeNull();
    expect(sanitizeCronFieldInput('0', 'dayOfMonth', '*')).toBeNull();
    expect(sanitizeCronFieldInput('31', 'dayOfMonth', '3')).toBe('31');
    expect(sanitizeCronFieldInput('32', 'dayOfMonth', '3')).toBeNull();
    expect(sanitizeCronFieldInput('12', 'month', '1')).toBe('12');
    expect(sanitizeCronFieldInput('13', 'month', '1')).toBeNull();
    expect(sanitizeCronFieldInput('7', 'dayOfWeek', '*')).toBe('7');
    expect(sanitizeCronFieldInput('8', 'dayOfWeek', '*')).toBeNull();
    // Multi-digit range mid-typing ('5-1' -> '5-15')
    expect(sanitizeCronFieldInput('5-1', 'minute', '5-')).toBe('5-1');
    expect(sanitizeCronFieldInput('5-15', 'minute', '5-1')).toBe('5-15');
    // Trailing comma while typing a list ('1,15')
    expect(sanitizeCronFieldInput('1,', 'minute', '1')).toBe('1,');
    expect(sanitizeCronFieldInput('1,15', 'minute', '1,')).toBe('1,15');
    // Zero step '*/0' is blocked
    expect(sanitizeCronFieldInput('*/0', 'minute', '*/')).toBeNull();
  });

  it('allows and uppercases valid month/weekday names while blocking other letters', () => {
    expect(sanitizeCronFieldInput('*j', 'month', '*')).toBe('J');
    expect(sanitizeCronFieldInput('ja', 'month', 'J')).toBe('JA');
    expect(sanitizeCronFieldInput('jan-mar', 'month', 'JA')).toBe('JAN-MAR');
    expect(sanitizeCronFieldInput('z', 'month', '*')).toBeNull();
    expect(sanitizeCronFieldInput('janx', 'month', 'JAN')).toBeNull();

    expect(sanitizeCronFieldInput('*m', 'dayOfWeek', '*')).toBe('M');
    expect(sanitizeCronFieldInput('mon-fri', 'dayOfWeek', 'M')).toBe('MON-FRI');
    expect(sanitizeCronFieldInput('a', 'dayOfWeek', '*')).toBeNull();
  });
});

describe('sanitizeCronExpressionInput', () => {
  it('accepts valid cron characters, macros, and uppercases aliases while rejecting invalid input', () => {
    expect(sanitizeCronExpressionInput('0 9 * jan mon-fri')).toBe('0 9 * JAN MON-FRI');
    expect(sanitizeCronExpressionInput('@da')).toBe('@da');
    expect(sanitizeCronExpressionInput('@daily')).toBe('@daily');
    expect(sanitizeCronExpressionInput('@unknown')).toBeNull();
    expect(sanitizeCronExpressionInput('0 9 * * hello')).toBeNull();
    expect(sanitizeCronExpressionInput('0 9 * * $!')).toBeNull();
  });
});
