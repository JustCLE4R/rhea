import { CronExpressionParser } from 'cron-parser';
import cronstrue from 'cronstrue';

export interface CronField {
  key: 'minute' | 'hour' | 'dayOfMonth' | 'month' | 'dayOfWeek';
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

  let description: string | null = null;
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
