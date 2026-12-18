/**
 * systemd `OnCalendar=` and timespan checking. The grammar here is the common subset of
 * systemd.time(7): shorthands, `[Dow] [Y-M-D] [H:M[:S]] [UTC]` with lists, ranges and steps.
 * Anything outside that subset is rejected with a message rather than guessed at.
 */

export type CalendarResult =
  | { ok: true; spec: CalendarSpec; summary: string }
  | { ok: false; error: string };

export interface CalendarSpec {
  years: number[] | null; // null = any
  months: number[];
  days: number[];
  weekdays: number[] | null; // 0 = Monday … 6 = Sunday; null = any
  hours: number[];
  minutes: number[];
  seconds: number[];
  utc: boolean;
  /** A zone name this checker cannot compute run times for. */
  otherZone: string | null;
}

const SHORTHANDS: Record<string, string> = {
  minutely: '*-*-* *:*:00',
  hourly: '*-*-* *:00:00',
  daily: '*-*-* 00:00:00',
  weekly: 'Mon *-*-* 00:00:00',
  monthly: '*-*-01 00:00:00',
  quarterly: '*-01,04,07,10-01 00:00:00',
  semiannually: '*-01,07-01 00:00:00',
  yearly: '*-01-01 00:00:00',
  annually: '*-01-01 00:00:00',
};

const DOW: Record<string, number> = {
  mon: 0,
  monday: 0,
  tue: 1,
  tuesday: 1,
  wed: 2,
  wednesday: 2,
  thu: 3,
  thursday: 3,
  fri: 4,
  friday: 4,
  sat: 5,
  saturday: 5,
  sun: 6,
  sunday: 6,
};

class CalendarError extends Error {}

function fail(message: string): never {
  throw new CalendarError(message);
}

function range(min: number, max: number): number[] {
  const out: number[] = [];
  for (let i = min; i <= max; i++) out.push(i);
  return out;
}

/** One field such as `*`, `5`, `1,15`, `1..5`, a step like every 15, `0/15` → the sorted values it matches. */
function parseField(text: string, min: number, max: number, label: string): number[] {
  if (text === '') fail(`Empty ${label}.`);
  const values = new Set<number>();
  for (const part of text.split(',')) {
    if (part === '') fail(`Empty entry in ${label} "${text}".`);
    let base = part;
    let step = 1;
    let hasStep = false;
    const slash = part.indexOf('/');
    if (slash >= 0) {
      base = part.slice(0, slash);
      const stepText = part.slice(slash + 1);
      if (!/^\d+$/.test(stepText) || Number(stepText) < 1) {
        fail(`The step in ${label} "${part}" must be a positive whole number.`);
      }
      step = Number(stepText);
      hasStep = true;
    }
    let from: number;
    let to: number;
    if (base === '*') {
      from = min;
      to = max;
    } else if (base.includes('..')) {
      const [a, b, ...rest] = base.split('..');
      if (rest.length > 0 || !/^\d+$/.test(a ?? '') || !/^\d+$/.test(b ?? '')) {
        fail(`"${part}" is not a valid range in ${label}.`);
      }
      from = Number(a);
      to = Number(b);
      if (from > to) fail(`The range "${part}" in ${label} runs backwards.`);
    } else if (/^\d+$/.test(base)) {
      from = Number(base);
      to = hasStep ? max : from;
    } else {
      fail(`"${part}" is not a number in ${label}.`);
    }
    if (from < min || to > max) fail(`${label} must be between ${min} and ${max}, not "${part}".`);
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return [...values].sort((a, b) => a - b);
}

function parseWeekdays(text: string): number[] {
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const bits = part.toLowerCase().split('..');
    if (bits.length > 2) fail(`"${part}" is not a valid weekday range.`);
    const resolve = (name: string): number => {
      const v = DOW[name];
      if (v === undefined) fail(`"${name}" is not a weekday (use Mon, Tue, Wed, Thu, Fri, Sat, Sun).`);
      return v;
    };
    const a = resolve(bits[0] ?? '');
    const b = bits.length === 2 ? resolve(bits[1] ?? '') : a;
    if (a > b) fail(`The weekday range "${part}" runs backwards; write it as two ranges.`);
    for (let d = a; d <= b; d++) out.add(d);
  }
  return [...out].sort((x, y) => x - y);
}

function parseCalendar(raw: string): CalendarSpec {
  let text = raw.trim();
  if (text === '') fail('Enter a schedule, for example "daily" or "Mon..Fri *-*-* 09:00:00".');
  if (text.length > 200) fail('That schedule is too long.');
  const lower = text.toLowerCase();
  if (lower in SHORTHANDS) text = SHORTHANDS[lower] ?? text;
  if (lower === 'now' || lower === 'today' || lower === 'tomorrow' || lower === 'yesterday') {
    fail('"now", "today" and similar words are not valid in OnCalendar.');
  }
  if (text.includes('~')) {
    fail('The ~ (end-of-month) form is not checked here. Test it with: systemd-analyze calendar "…"');
  }

  const tokens = text.split(/\s+/);
  let utc = false;
  let otherZone: string | null = null;
  const last = tokens[tokens.length - 1] ?? '';
  if (tokens.length > 1 && /^[A-Za-z][A-Za-z0-9_+/-]*$/.test(last) && !(last.toLowerCase() in DOW) && !/[-:]/.test(last)) {
    tokens.pop();
    if (last.toUpperCase() === 'UTC') utc = true;
    else if (/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(last)) otherZone = last;
    else fail(`"${last}" is not a time zone I can check. Use UTC or Region/City.`);
  }

  let dow: number[] | null = null;
  let dateTok: string | null = null;
  let timeTok: string | null = null;
  for (const tok of tokens) {
    if (/^[A-Za-z]/.test(tok)) {
      if (dow) fail('Only one weekday list is allowed.');
      dow = parseWeekdays(tok);
    } else if (tok.includes(':')) {
      if (timeTok) fail('Only one time of day is allowed.');
      timeTok = tok;
    } else if (tok.includes('-') || /^\*$/.test(tok)) {
      if (dateTok) fail('Only one date is allowed.');
      dateTok = tok;
    } else {
      fail(`"${tok}" is not a weekday, date or time.`);
    }
  }

  let years: number[] | null = null;
  let months = range(1, 12);
  let days = range(1, 31);
  if (dateTok) {
    const parts = dateTok.split('-');
    if (parts.length === 3) {
      const [y, m, d] = parts as [string, string, string];
      years = y === '*' ? null : parseField(y, 1970, 2200, 'year');
      months = parseField(m, 1, 12, 'month');
      days = parseField(d, 1, 31, 'day');
    } else if (parts.length === 2) {
      months = parseField(parts[0] ?? '', 1, 12, 'month');
      days = parseField(parts[1] ?? '', 1, 31, 'day');
    } else {
      fail(`"${dateTok}" is not a date. Use year-month-day, like *-*-01 or 2027-01-15.`);
    }
  }

  let hours = [0];
  let minutes = [0];
  let seconds = [0];
  const hasTime = timeTok !== null;
  if (timeTok) {
    const parts = timeTok.split(':');
    if (parts.length < 2 || parts.length > 3) fail(`"${timeTok}" is not a time. Use HH:MM or HH:MM:SS.`);
    hours = parseField(parts[0] ?? '', 0, 23, 'hour');
    minutes = parseField(parts[1] ?? '', 0, 59, 'minute');
    seconds = parts.length === 3 ? parseField(parts[2] ?? '', 0, 59, 'second') : [0];
  }
  if (!hasTime && !dateTok && !dow) fail('Nothing to schedule: add a weekday, a date or a time.');

  return { years, months, days, weekdays: dow, hours, minutes, seconds, utc, otherZone };
}

export function validateOnCalendar(expr: string): CalendarResult {
  try {
    const spec = parseCalendar(expr);
    return { ok: true, spec, summary: describeSpec(spec) };
  } catch (err) {
    if (err instanceof CalendarError) return { ok: false, error: err.message };
    return { ok: false, error: 'That schedule could not be read.' };
  }
}

function describeSpec(spec: CalendarSpec): string {
  const every = (v: number[], max: number) => v.length === max + 1 || v.length === max;
  const t =
    spec.hours.length === 1 && spec.minutes.length === 1 && spec.seconds.length === 1
      ? `at ${String(spec.hours[0]).padStart(2, '0')}:${String(spec.minutes[0]).padStart(2, '0')}:${String(spec.seconds[0]).padStart(2, '0')}`
      : every(spec.hours, 23) && every(spec.minutes, 59)
        ? 'every minute'
        : `${spec.hours.length * spec.minutes.length * spec.seconds.length} times a day`;
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dow = spec.weekdays ? ` on ${spec.weekdays.map((d) => names[d]).join(', ')}` : '';
  const zone = spec.utc ? ' (UTC)' : spec.otherZone ? ` (${spec.otherZone})` : '';
  return `${t}${dow}${zone}`;
}

/** The next `count` run times after `from`, or null when they can't be computed here. */
export function nextRuns(spec: CalendarSpec, from: Date, count = 5): Date[] | null {
  if (spec.otherZone) return null;
  const utc = spec.utc;
  const y0 = utc ? from.getUTCFullYear() : from.getFullYear();
  const m0 = utc ? from.getUTCMonth() : from.getMonth();
  const d0 = utc ? from.getUTCDate() : from.getDate();
  const at = (y: number, mo: number, d: number, h: number, mi: number, s: number) =>
    utc ? new Date(Date.UTC(y, mo, d, h, mi, s)) : new Date(y, mo, d, h, mi, s);

  const out: Date[] = [];
  for (let i = 0; i < 366 * 12 && out.length < count; i++) {
    const day = at(y0, m0, d0 + i, 12, 0, 0); // noon avoids DST edges when reading the date back
    const y = utc ? day.getUTCFullYear() : day.getFullYear();
    const mo = utc ? day.getUTCMonth() : day.getMonth();
    const d = utc ? day.getUTCDate() : day.getDate();
    const wd = ((utc ? day.getUTCDay() : day.getDay()) + 6) % 7;
    if (
      (spec.years !== null && !spec.years.includes(y)) ||
      !spec.months.includes(mo + 1) ||
      !spec.days.includes(d) ||
      (spec.weekdays !== null && !spec.weekdays.includes(wd))
    ) {
      continue;
    }
    for (const h of spec.hours) {
      for (const mi of spec.minutes) {
        for (const s of spec.seconds) {
          const t = at(y, mo, d, h, mi, s);
          if (t.getTime() > from.getTime()) out.push(t);
        }
      }
    }
  }
  return out.sort((x, y) => x.getTime() - y.getTime()).slice(0, count);
}

// ── Timespans (OnBootSec=, RandomizedDelaySec=, RestartSec=, …) ──────────────

const TIME_UNITS = new Set([
  'usec',
  'us',
  'μs',
  'msec',
  'ms',
  'seconds',
  'second',
  'sec',
  's',
  'minutes',
  'minute',
  'min',
  'm',
  'hours',
  'hour',
  'hr',
  'h',
  'days',
  'day',
  'd',
  'weeks',
  'week',
  'w',
  'months',
  'month',
  'M',
  'years',
  'year',
  'y',
]);

/** `5min`, `1h 30min`, `90` (seconds), `infinity`. */
export function isValidTimespan(text: string): boolean {
  const t = text.trim();
  if (t === '') return false;
  if (t === 'infinity' || /^\d+$/.test(t)) return true;
  const piece = /(\d+(?:\.\d+)?)\s*([^\d\s.]+)\s*/y;
  let pos = 0;
  let count = 0;
  while (pos < t.length) {
    piece.lastIndex = pos;
    const m = piece.exec(t);
    if (!m || !TIME_UNITS.has(m[2] ?? '')) return false;
    pos = piece.lastIndex;
    count += 1;
  }
  return count > 0;
}
