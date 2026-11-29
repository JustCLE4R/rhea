/**
 * Pure UTC calendar arithmetic (zero local-DST off-by-one bugs).
 * Covers date difference, add/subtract (including business days & leap-year clamping),
 * and exact age + next-birthday countdown.
 */

const MS_PER_DAY = 86_400_000;

export type DateOffsetUnit = 'days' | 'weeks' | 'months' | 'years' | 'business-days';

export interface UtcYmd {
  year: number;
  month: number; // 1–12
  day: number; // 1–31
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInUtcMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function parseIsoDateUtc(raw: string): { ymd: UtcYmd | null; utcMs: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { ymd: null, utcMs: null, error: null };

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { ymd: null, utcMs: null, error: 'Use YYYY-MM-DD date format.' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) {
    return { ymd: null, utcMs: null, error: `Month ${month} is out of range (1–12).` };
  }
  const maxDay = daysInUtcMonth(year, month);
  if (day < 1 || day > maxDay) {
    return {
      ymd: null,
      utcMs: null,
      error: `${year}-${String(month).padStart(2, '0')} has at most ${maxDay} days (got ${day}).`,
    };
  }

  return {
    ymd: { year, month, day },
    utcMs: Date.UTC(year, month - 1, day),
    error: null,
  };
}

export function formatUtcYmd(utcMs: number): string {
  const d = new Date(utcMs);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatUtcReadable(utcMs: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(utcMs));
}

/**
 * Counts weekdays (Mon–Fri) between `startMs` (inclusive) and `endMs` (exclusive) in O(1).
 */
export function countBusinessDaysExclusive(startUtcMs: number, endUtcMs: number): number {
  const lo = Math.min(startUtcMs, endUtcMs);
  const hi = Math.max(startUtcMs, endUtcMs);
  const totalDays = Math.round((hi - lo) / MS_PER_DAY);
  if (totalDays === 0) return 0;

  const fullWeeks = Math.floor(totalDays / 7);
  const remainder = totalDays % 7;
  let weekdays = fullWeeks * 5;

  const startDow = new Date(lo).getUTCDay(); // 0=Sun..6=Sat
  for (let i = 0; i < remainder; i++) {
    const dow = (startDow + i) % 7;
    if (dow !== 0 && dow !== 6) {
      weekdays += 1;
    }
  }
  return weekdays;
}

export interface DateDifferenceResult {
  inverted: boolean;
  years: number;
  months: number;
  days: number;
  totalDays: number;
  fullWeeks: number;
  remainingDaysAfterWeeks: number;
  businessDays: number;
  error: string | null;
}

export function calculateDateDifference(
  startIso: string,
  endIso: string,
): DateDifferenceResult | null {
  if (!startIso.trim() || !endIso.trim()) return null;

  const a = parseIsoDateUtc(startIso);
  if (a.error || !a.ymd || a.utcMs === null) {
    return {
      inverted: false,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      fullWeeks: 0,
      remainingDaysAfterWeeks: 0,
      businessDays: 0,
      error: `Start date: ${a.error ?? 'Invalid date.'}`,
    };
  }

  const b = parseIsoDateUtc(endIso);
  if (b.error || !b.ymd || b.utcMs === null) {
    return {
      inverted: false,
      years: 0,
      months: 0,
      days: 0,
      totalDays: 0,
      fullWeeks: 0,
      remainingDaysAfterWeeks: 0,
      businessDays: 0,
      error: `End date: ${b.error ?? 'Invalid date.'}`,
    };
  }

  const inverted = a.utcMs > b.utcMs;
  const from = inverted ? b.ymd : a.ymd;
  const to = inverted ? a.ymd : b.ymd;
  const toMs = Math.max(a.utcMs, b.utcMs);

  const anchorAtMonthOffset = (monthOffset: number): number => {
    const absMonths = from.year * 12 + (from.month - 1) + monthOffset;
    const yr = Math.floor(absMonths / 12);
    const mo = (absMonths % 12) + 1;
    const d = Math.min(from.day, daysInUtcMonth(yr, mo));
    return Date.UTC(yr, mo - 1, d);
  };

  let fullMonths = (to.year - from.year) * 12 + (to.month - from.month);
  let anchorMs = anchorAtMonthOffset(fullMonths);
  if (anchorMs > toMs) {
    fullMonths -= 1;
    anchorMs = anchorAtMonthOffset(fullMonths);
  }

  const years = Math.floor(fullMonths / 12);
  const months = fullMonths % 12;
  const days = Math.round((toMs - anchorMs) / MS_PER_DAY);

  const totalDays = Math.round(Math.abs(b.utcMs - a.utcMs) / MS_PER_DAY);

  return {
    inverted,
    years,
    months,
    days,
    totalDays,
    fullWeeks: Math.floor(totalDays / 7),
    remainingDaysAfterWeeks: totalDays % 7,
    businessDays: countBusinessDaysExclusive(a.utcMs, b.utcMs),
    error: null,
  };
}

export function addSubtractFromDate(
  startIso: string,
  operation: 'add' | 'subtract',
  amount: number,
  unit: DateOffsetUnit,
): { resultIso: string; readable: string; error: string | null } | null {
  if (!startIso.trim()) return null;
  const parsed = parseIsoDateUtc(startIso);
  if (parsed.error || !parsed.ymd || parsed.utcMs === null) {
    return { resultIso: '', readable: '', error: parsed.error ?? 'Invalid start date.' };
  }
  if (!Number.isInteger(amount) || amount < 0 || amount > 100_000) {
    return {
      resultIso: '',
      readable: '',
      error: 'Enter a whole number between 0 and 100,000.',
    };
  }

  const signed = operation === 'subtract' ? -amount : amount;
  let targetMs = parsed.utcMs;

  if (unit === 'days') {
    targetMs += signed * MS_PER_DAY;
  } else if (unit === 'weeks') {
    targetMs += signed * 7 * MS_PER_DAY;
  } else if (unit === 'years' || unit === 'months') {
    const totalMonths =
      parsed.ymd.year * 12 + (parsed.ymd.month - 1) + (unit === 'years' ? signed * 12 : signed);
    const newYear = Math.floor(totalMonths / 12);
    const newMonth = (((totalMonths % 12) + 12) % 12) + 1;
    if (newYear < 1 || newYear > 9999) {
      return { resultIso: '', readable: '', error: 'Resulting year is outside 0001–9999.' };
    }
    const clampedDay = Math.min(parsed.ymd.day, daysInUtcMonth(newYear, newMonth));
    targetMs = Date.UTC(newYear, newMonth - 1, clampedDay);
  } else {
    // Business days (Mon–Fri)
    const step = signed >= 0 ? 1 : -1;
    let remaining = Math.abs(signed);
    let cursor = parsed.utcMs;

    if (remaining > 0) {
      while (remaining > 0) {
        if (remaining >= 5) {
          const dow = new Date(cursor).getUTCDay();
          if (dow >= 1 && dow <= 5) {
            const jumps = Math.floor(remaining / 5);
            cursor += step * jumps * 7 * MS_PER_DAY;
            remaining -= jumps * 5;
            if (remaining === 0) break;
          }
        }
        cursor += step * MS_PER_DAY;
        const nextDow = new Date(cursor).getUTCDay();
        if (nextDow !== 0 && nextDow !== 6) {
          remaining -= 1;
        }
      }
      targetMs = cursor;
    }
  }

  return {
    resultIso: formatUtcYmd(targetMs),
    readable: formatUtcReadable(targetMs),
    error: null,
  };
}

export interface AgeCalculationResult {
  years: number;
  months: number;
  days: number;
  totalDaysLived: number;
  bornWeekday: string;
  nextBirthdayIso: string;
  daysUntilNextBirthday: number;
  error: string | null;
}

export function calculateExactAge(
  birthIso: string,
  now: Date = new Date(),
): AgeCalculationResult | null {
  if (!birthIso.trim()) return null;
  const birth = parseIsoDateUtc(birthIso);
  if (birth.error || !birth.ymd || birth.utcMs === null) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDaysLived: 0,
      bornWeekday: '',
      nextBirthdayIso: '',
      daysUntilNextBirthday: 0,
      error: birth.error ?? 'Invalid birth date.',
    };
  }

  const todayIso = formatUtcYmd(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const today = parseIsoDateUtc(todayIso);
  if (!today.ymd || today.utcMs === null) return null;

  if (birth.utcMs > today.utcMs) {
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDaysLived: 0,
      bornWeekday: '',
      nextBirthdayIso: '',
      daysUntilNextBirthday: 0,
      error: 'Birth date cannot be in the future.',
    };
  }

  const diff = calculateDateDifference(birthIso, todayIso);
  const bornWeekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(new Date(birth.utcMs));

  // Compute next birthday (Feb 29 celebrates on Feb 28 in non-leap years)
  const birthYmd = birth.ymd;
  const bdayForYear = (yr: number): number => {
    const day = Math.min(birthYmd.day, daysInUtcMonth(yr, birthYmd.month));
    return Date.UTC(yr, birthYmd.month - 1, day);
  };

  let nextBdayMs = bdayForYear(today.ymd.year);
  if (nextBdayMs < today.utcMs) {
    nextBdayMs = bdayForYear(today.ymd.year + 1);
  }

  return {
    years: diff?.years ?? 0,
    months: diff?.months ?? 0,
    days: diff?.days ?? 0,
    totalDaysLived: diff?.totalDays ?? 0,
    bornWeekday,
    nextBirthdayIso: formatUtcYmd(nextBdayMs),
    daysUntilNextBirthday: Math.round((nextBdayMs - today.utcMs) / MS_PER_DAY),
    error: null,
  };
}
