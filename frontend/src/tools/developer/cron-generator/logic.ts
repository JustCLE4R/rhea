import { CronExpressionParser } from 'cron-parser';
import cronstrue from 'cronstrue';

export type CronFieldKey = 'minute' | 'hour' | 'dayOfMonth' | 'month' | 'dayOfWeek';

export interface CronField {
  key: CronFieldKey;
  label: string;
  hint: string;
}

export const CRON_FIELDS: readonly CronField[] = [
  { key: 'minute', label: 'Minute', hint: '0–59' },
  { key: 'hour', label: 'Hour', hint: '0–23' },
  { key: 'dayOfMonth', label: 'Day of month', hint: '1–31' },
  { key: 'month', label: 'Month', hint: '1–12 or JAN–DEC' },
  { key: 'dayOfWeek', label: 'Day of week', hint: '0–7 (0/7 = Sun) or SUN–SAT' },
];

export const CRON_PRESETS: readonly { label: string; expression: string }[] = [
  { label: 'Every minute', expression: '* * * * *' },
  { label: 'Every 5 minutes', expression: '*/5 * * * *' },
  { label: 'Every 15 minutes', expression: '*/15 * * * *' },
  { label: 'Every hour', expression: '0 * * * *' },
  { label: 'Every day at midnight', expression: '0 0 * * *' },
  { label: 'Every day at 09:00', expression: '0 9 * * *' },
  { label: 'Weekdays at 09:00', expression: '0 9 * * 1-5' },
  { label: 'Every Monday at 00:00', expression: '0 0 * * 1' },
  { label: 'First day of every month', expression: '0 0 1 * *' },
  { label: 'Every year on Jan 1', expression: '0 0 1 1 *' },
];

const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

export interface CronOptions {
  /** Reference time for "next runs". */
  now: Date;
  /** IANA time zone, e.g. "UTC" or "Europe/Berlin". */
  timezone: string;
  use24Hour: boolean;
  count: number;
}

export interface CronAnalysis {
  /** The 5-field expression actually evaluated (macros expanded). */
  expression: string;
  description: string | null;
  nextRuns: Date[];
  error: string | null;
}

/** Expands `@daily`-style macros and normalises whitespace. */
export function normalizeCron(input: string): string {
  const trimmed = input.trim();
  return MACROS[trimmed.toLowerCase()] ?? trimmed.split(/\s+/).join(' ');
}

/** Splits an expression into its 5 fields (padding missing ones with ''), for the visual builder. */
export function splitCron(expression: string): string[] {
  const fields = normalizeCron(expression).split(' ').filter(Boolean);
  return CRON_FIELDS.map((_, index) => fields[index] ?? '');
}

export function joinCron(fields: readonly string[]): string {
  return fields.map((field) => field.trim() || '*').join(' ');
}

interface FieldConstraint {
  min: number;
  max: number;
  maxDigits: number;
  names: readonly string[];
}

const MONTH_NAMES = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

const WEEKDAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

const FIELD_CONSTRAINTS: Record<CronFieldKey, FieldConstraint> = {
  minute: { min: 0, max: 59, maxDigits: 2, names: [] },
  hour: { min: 0, max: 23, maxDigits: 2, names: [] },
  dayOfMonth: { min: 1, max: 31, maxDigits: 2, names: [] },
  month: { min: 1, max: 12, maxDigits: 2, names: MONTH_NAMES },
  dayOfWeek: { min: 0, max: 7, maxDigits: 1, names: WEEKDAY_NAMES },
};

function isValidAtom(atom: string, constraint: FieldConstraint, allowPartialName: boolean): boolean {
  if (/^\d+$/.test(atom)) {
    if (atom.length > constraint.maxDigits) return false;
    const num = Number(atom);
    return num >= constraint.min && num <= constraint.max;
  }
  if (constraint.names.length > 0 && /^[A-Z]{1,3}$/.test(atom)) {
    return allowPartialName
      ? constraint.names.some((name) => name.startsWith(atom))
      : constraint.names.includes(atom);
  }
  return false;
}

/**
 * Checks whether a non-empty uppercase string is a valid (or valid in-progress)
 * cron token for the given field.
 */
export function isValidCronFieldDraft(value: string, key: CronFieldKey): boolean {
  if (value === '') return false;
  if (value.startsWith(',') || value.includes(',,')) return false;

  const constraint = FIELD_CONSTRAINTS[key];
  const segments = value.split(',');

  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const segment = segments[segIdx] ?? '';
    const isLastSegment = segIdx === segments.length - 1;

    // Allow a trailing comma (`1,`) only on the final segment while typing a list.
    if (segment === '') {
      if (!isLastSegment) return false;
      continue;
    }

    const slashParts = segment.split('/');
    if (slashParts.length > 2) return false;

    const rangePart = slashParts[0] ?? '';
    const hasStep = slashParts.length === 2;
    const stepPart = slashParts[1] ?? '';

    if (rangePart === '') return false;

    if (hasStep && stepPart !== '') {
      if (!/^\d+$/.test(stepPart) || stepPart.length > constraint.maxDigits) return false;
      if (stepPart.startsWith('0')) return false;
      const stepNum = Number(stepPart);
      if (stepNum < 1 || stepNum > constraint.max) return false;
    }

    if (rangePart !== '*') {
      const bounds = rangePart.split('-');
      if (bounds.length > 2) return false;

      const startBound = bounds[0] ?? '';
      if (startBound === '') return false;

      if (bounds.length === 1) {
        // Partial alias (`J`, `JA`) is allowed only when actively typing the very end of the field.
        const allowPartial = isLastSegment && !hasStep;
        if (!isValidAtom(startBound, constraint, allowPartial)) return false;
      } else {
        // Once `-` is typed, the start bound must be a complete number or 3-letter alias.
        if (!isValidAtom(startBound, constraint, false)) return false;
        const endBound = bounds[1] ?? '';
        if (endBound !== '') {
          const allowPartialEnd = isLastSegment && !hasStep;
          if (!isValidAtom(endBound, constraint, allowPartialEnd)) return false;
        }
      }
    }
  }

  return true;
}

/**
 * Normalizes a keystroke/paste into a single cron field:
 * - Clearing the field (`""`) resets it to `"*"`.
 * - Typing a value when the field is `"*"` replaces `"*"` instead of producing `"*5"` or `"5*"`,
 *   while still preserving `"*\/"` for step expressions (`*\/15`).
 * - Rejects characters, letters, or out-of-range numbers that cannot form a valid cron field
 *   by returning `null` (caller keeps the previous value).
 */
export function sanitizeCronFieldInput(
  rawInput: string,
  key: CronFieldKey,
  previousValue: string,
): string | null {
  const trimmed = rawInput.trim().toUpperCase();
  if (trimmed === '') return '*';

  let candidate = trimmed;
  if (previousValue.trim() === '*' && candidate !== '*') {
    if (candidate.startsWith('*') && !candidate.startsWith('*/')) {
      candidate = candidate.slice(1);
    } else if (candidate.endsWith('*') && !candidate.endsWith(',*')) {
      candidate = candidate.slice(0, -1);
    }
  }

  if (candidate === '') return '*';
  return isValidCronFieldDraft(candidate, key) ? candidate : null;
}

const ALL_ALIASES = [...MONTH_NAMES, ...WEEKDAY_NAMES];
const MACRO_KEYS = Object.keys(MACROS);

/**
 * Validates edits to the full 5-field cron expression input, blocking non-cron characters
 * and invalid letters while still allowing normal editing, spaces, and `@daily`-style macros.
 * Returns the normalized string (uppercasing month/weekday aliases), or `null` if invalid.
 */
export function sanitizeCronExpressionInput(rawInput: string): string | null {
  if (rawInput === '') return '';

  const trimmedStart = rawInput.trimStart();
  if (trimmedStart.startsWith('@')) {
    const macroCandidate = trimmedStart.trimEnd().toLowerCase();
    if (!/^@[a-z]*$/.test(macroCandidate)) return null;
    if (
      macroCandidate !== '@' &&
      !MACRO_KEYS.some((macro) => macro.startsWith(macroCandidate))
    ) {
      return null;
    }
    return macroCandidate;
  }

  // Only allow digits, cron operators, spaces, and valid month/weekday letters.
  if (!/^[0-9*,\-/A-Za-z ]+$/.test(rawInput)) return null;

  const uppercased = rawInput.replace(/[a-z]+/g, (match) => match.toUpperCase());
  const letterTokens = uppercased.match(/[A-Z]+/g) ?? [];
  for (const letters of letterTokens) {
    if (!ALL_ALIASES.some((alias) => alias.startsWith(letters))) {
      return null;
    }
  }

  return uppercased;
}

function cleanError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error:\s*/, '');
}

/** Validates, describes, and schedules a 5-field cron expression. Never throws. */
export function analyzeCron(input: string, options: CronOptions): CronAnalysis {
  const expression = normalizeCron(input);
  if (expression === '') return { expression, description: null, nextRuns: [], error: null };

  const fieldCount = expression.split(' ').length;
  if (fieldCount !== 5) {
    return {
      expression,
      description: null,
      nextRuns: [],
      error: `Expected 5 fields (minute hour day-of-month month day-of-week), found ${fieldCount}.`,
    };
  }

  const nextRuns: Date[] = [];
  try {
    const schedule = CronExpressionParser.parse(expression, { currentDate: options.now, tz: options.timezone, strict: false });
    for (let i = 0; i < options.count; i += 1) nextRuns.push(schedule.next().toDate());
  } catch (error) {
    return { expression, description: null, nextRuns: [], error: cleanError(error) };
  }

  let description: string;
  try {
    description = cronstrue.toString(expression, {
      use24HourTimeFormat: options.use24Hour,
      throwExceptionOnParseError: true,
    });
  } catch (error) {
    return { expression, description: null, nextRuns: [], error: cleanError(error) };
  }
  return { expression, description, nextRuns, error: null };
}

export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Formats a run time in the given zone, e.g. "Mon, Jan 5, 2026, 09:00". */
export function formatRun(date: Date, timezone: string, use24Hour: boolean): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: use24Hour ? 'h23' : 'h12',
    timeZone: timezone,
  }).format(date);
}
