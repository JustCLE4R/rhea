/**
 * Pure four-mode percentage calculators with zero-denominator and negative-value handling.
 */

export interface CalcScalarResult {
  value: number | null;
  formatted: string;
  detail?: string;
  error: string | null;
}

export function formatCleanNum(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (Object.is(n, -0) || n === 0) return '0';
  return String(Number(n.toPrecision(12)));
}

function parsePair(aRaw: string, bRaw: string): { a: number; b: number } | { empty: true } | { error: string } {
  if (!aRaw.trim() || !bRaw.trim()) return { empty: true };
  const a = Number(aRaw.trim());
  const b = Number(bRaw.trim());
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return { error: 'Enter valid finite numbers.' };
  }
  return { a, b };
}

/** 1. What is X% of Y? */
export function calcPercentOf(percentRaw: string, totalRaw: string): CalcScalarResult {
  const parsed = parsePair(percentRaw, totalRaw);
  if ('empty' in parsed) return { value: null, formatted: '', error: null };
  if ('error' in parsed) return { value: null, formatted: '', error: parsed.error };

  const val = (parsed.a / 100) * parsed.b;
  return { value: val, formatted: formatCleanNum(val), error: null };
}

/** 2. X is what % of Y? */
export function calcWhatPercent(partRaw: string, wholeRaw: string): CalcScalarResult {
  const parsed = parsePair(partRaw, wholeRaw);
  if ('empty' in parsed) return { value: null, formatted: '', error: null };
  if ('error' in parsed) return { value: null, formatted: '', error: parsed.error };

  if (parsed.b === 0) {
    return {
      value: null,
      formatted: '',
      error: 'Denominator (Y) cannot be zero when dividing X by Y.',
    };
  }
  const pct = (parsed.a / parsed.b) * 100;
  return { value: pct, formatted: `${formatCleanNum(pct)}%`, error: null };
}

/** 3. Percentage increase / decrease from X to Y */
export function calcPercentageChange(fromRaw: string, toRaw: string): CalcScalarResult {
  const parsed = parsePair(fromRaw, toRaw);
  if ('empty' in parsed) return { value: null, formatted: '', error: null };
  if ('error' in parsed) return { value: null, formatted: '', error: parsed.error };

  if (parsed.a === 0) {
    return {
      value: null,
      formatted: '',
      error: 'Starting value (X) cannot be zero when computing relative % change.',
    };
  }

  const diff = parsed.b - parsed.a;
  const pct = (diff / Math.abs(parsed.a)) * 100;
  const sign = pct > 0 ? '+' : '';
  const direction = pct > 0 ? 'Increase' : pct < 0 ? 'Decrease' : 'No change';
  return {
    value: pct,
    formatted: `${sign}${formatCleanNum(pct)}%`,
    detail: `${direction} (difference: ${diff >= 0 ? '+' : ''}${formatCleanNum(diff)})`,
    error: null,
  };
}

/** 4. Reverse percentage: original value before an X% increase or decrease */
export function calcReversePercentage(
  finalValueRaw: string,
  percentRaw: string,
  direction: 'increase' | 'decrease',
): CalcScalarResult {
  const parsed = parsePair(finalValueRaw, percentRaw);
  if ('empty' in parsed) return { value: null, formatted: '', error: null };
  if ('error' in parsed) return { value: null, formatted: '', error: parsed.error };

  const multiplier =
    direction === 'increase' ? 1 + parsed.b / 100 : 1 - parsed.b / 100;

  if (multiplier === 0) {
    return {
      value: null,
      formatted: '',
      error:
        direction === 'decrease'
          ? 'A 100% decrease reduces any original value to 0 — original value cannot be recovered.'
          : 'A -100% increase reduces any original value to 0 — original value cannot be recovered.',
    };
  }

  const original = parsed.a / multiplier;
  return {
    value: original,
    formatted: formatCleanNum(original),
    detail: `Change amount: ${formatCleanNum(parsed.a - original)}`,
    error: null,
  };
}
