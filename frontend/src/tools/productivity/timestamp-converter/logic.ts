/**
 * Pure Unix timestamp, ISO-8601, and IANA timezone conversion utilities.
 * Accepts injectable `now: Date` for deterministic unit tests.
 */

export const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
] as const;

export type TimestampUnitMode = 'auto' | 'seconds' | 'milliseconds';

export interface ParsedTimestampInfo {
  epochMs: number;
  epochSeconds: number;
  detectedUnit: 'seconds' | 'milliseconds' | 'date-string';
  isoUtc: string;
  utcString: string;
  zonedFormatted: string;
  zonedIsoOffset: string;
  relativeText: string;
}

export interface TimestampConvertResult {
  info: ParsedTimestampInfo | null;
  error: string | null;
}

const MIN_VALID_MS = -8_640_000_000_000_000;
const MAX_VALID_MS = 8_640_000_000_000_000;

export function formatRelativeOffset(targetMs: number, now: Date = new Date()): string {
  const diffSec = Math.round((targetMs - now.getTime()) / 1000);
  if (Math.abs(diffSec) < 2) return 'just now';

  const future = diffSec > 0;
  const abs = Math.abs(diffSec);

  let amount: number;
  let unit: string;
  if (abs < 60) {
    amount = abs;
    unit = abs === 1 ? 'second' : 'seconds';
  } else if (abs < 3600) {
    amount = Math.floor(abs / 60);
    unit = amount === 1 ? 'minute' : 'minutes';
  } else if (abs < 86400) {
    amount = Math.floor(abs / 3600);
    unit = amount === 1 ? 'hour' : 'hours';
  } else if (abs < 86400 * 365) {
    amount = Math.floor(abs / 86400);
    unit = amount === 1 ? 'day' : 'days';
  } else {
    amount = Math.floor(abs / (86400 * 365.25));
    unit = amount === 1 ? 'year' : 'years';
  }

  return future ? `in ${amount} ${unit}` : `${amount} ${unit} ago`;
}

export function formatEpochInTimeZone(epochMs: number, timeZone: string): {
  human: string;
  isoWithOffset: string;
} {
  const date = new Date(epochMs);
  const human = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  }).format(date);

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const rawOffset = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const offsetSuffix = rawOffset === 'GMT' || rawOffset === 'UTC' ? 'Z' : rawOffset.replace(/^GMT/, '');
  const isoWithOffset = `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}${offsetSuffix}`;

  return { human, isoWithOffset };
}

/**
 * Converts a wall-clock `YYYY-MM-DD` + `HH:mm:ss` in `timeZone` into exact UTC epoch ms,
 * accounting for DST offsets via two-pass `Intl.DateTimeFormat` convergence.
 */
export function wallTimeToEpochMs(
  datePart: string,
  timePart: string,
  timeZone: string,
): { epochMs: number | null; error: string | null } {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart.trim());
  if (!dm) {
    return { epochMs: null, error: 'Enter a valid date in YYYY-MM-DD format.' };
  }
  const tm = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timePart.trim() || '00:00:00');
  if (!tm) {
    return { epochMs: null, error: 'Enter a valid time in HH:mm or HH:mm:ss format.' };
  }

  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const second = Number(tm[3] ?? '0');

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return { epochMs: null, error: 'Date or time components are out of valid calendar bounds.' };
  }

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);

  const getZonedAsUtc = (ms: number): number => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const p = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(p('year'), p('month') - 1, p('day'), p('hour'), p('minute'), p('second'));
  };

  try {
    let guess = targetAsUtc;
    for (let pass = 0; pass < 2; pass++) {
      const zoned = getZonedAsUtc(guess);
      guess += targetAsUtc - zoned;
    }
    return { epochMs: guess, error: null };
  } catch {
    return { epochMs: null, error: `Unsupported IANA timezone "${timeZone}".` };
  }
}

export function parseTimestampInput(
  rawInput: string,
  unitMode: TimestampUnitMode = 'auto',
  timeZone = 'UTC',
  now: Date = new Date(),
): TimestampConvertResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { info: null, error: null };
  }

  let epochMs: number;
  let detectedUnit: ParsedTimestampInfo['detectedUnit'];

  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      return { info: null, error: 'Numeric timestamp is outside finite IEEE-754 bounds.' };
    }

    if (unitMode === 'seconds') {
      epochMs = Math.round(num * 1000);
      detectedUnit = 'seconds';
    } else if (unitMode === 'milliseconds') {
      epochMs = Math.round(num);
      detectedUnit = 'milliseconds';
    } else {
      // Auto-detect: abs >= 1e11 (~1973 in ms or year 5138 in sec) -> milliseconds
      if (Math.abs(num) >= 1e11) {
        epochMs = Math.round(num);
        detectedUnit = 'milliseconds';
      } else {
        epochMs = Math.round(num * 1000);
        detectedUnit = 'seconds';
      }
    }
  } else {
    const parsed = Date.parse(trimmed);
    if (Number.isNaN(parsed)) {
      return {
        info: null,
        error:
          'Unrecognized timestamp or date string — enter Unix seconds/ms or an ISO-8601 string like "2026-03-15T14:30:00Z".',
      };
    }
    epochMs = parsed;
    detectedUnit = 'date-string';
  }

  if (epochMs < MIN_VALID_MS || epochMs > MAX_VALID_MS) {
    return {
      info: null,
      error: 'Timestamp exceeds JavaScript Date bounds (±8.64e15 milliseconds).',
    };
  }

  try {
    const d = new Date(epochMs);
    const zoned = formatEpochInTimeZone(epochMs, timeZone);
    return {
      info: {
        epochMs,
        epochSeconds: Math.floor(epochMs / 1000),
        detectedUnit,
        isoUtc: d.toISOString(),
        utcString: d.toUTCString(),
        zonedFormatted: zoned.human,
        zonedIsoOffset: zoned.isoWithOffset,
        relativeText: formatRelativeOffset(epochMs, now),
      },
      error: null,
    };
  } catch {
    return { info: null, error: `Invalid timezone "${timeZone}".` };
  }
}
