/**
 * Pure multi-category unit converter with clean IEEE-754 decimal formatting.
 */

export type UnitCategoryId =
  | 'length'
  | 'mass'
  | 'temperature'
  | 'data'
  | 'speed'
  | 'area'
  | 'time';

export interface UnitDefinition {
  id: string;
  label: string;
  symbol: string;
  /** Factor to base unit (omitted for affine units like temperature). */
  toBase?: number;
}

export interface UnitCategorySpec {
  id: UnitCategoryId;
  name: string;
  defaultFrom: string;
  defaultTo: string;
  units: readonly UnitDefinition[];
}

export const UNIT_CATEGORIES: readonly UnitCategorySpec[] = [
  {
    id: 'length',
    name: 'Length',
    defaultFrom: 'm',
    defaultTo: 'ft',
    units: [
      { id: 'mm', label: 'Millimeter', symbol: 'mm', toBase: 0.001 },
      { id: 'cm', label: 'Centimeter', symbol: 'cm', toBase: 0.01 },
      { id: 'm', label: 'Meter', symbol: 'm', toBase: 1 },
      { id: 'km', label: 'Kilometer', symbol: 'km', toBase: 1000 },
      { id: 'in', label: 'Inch', symbol: 'in', toBase: 0.0254 },
      { id: 'ft', label: 'Foot', symbol: 'ft', toBase: 0.3048 },
      { id: 'yd', label: 'Yard', symbol: 'yd', toBase: 0.9144 },
      { id: 'mi', label: 'Mile', symbol: 'mi', toBase: 1609.344 },
      { id: 'nmi', label: 'Nautical Mile', symbol: 'nmi', toBase: 1852 },
    ],
  },
  {
    id: 'mass',
    name: 'Weight / Mass',
    defaultFrom: 'kg',
    defaultTo: 'lb',
    units: [
      { id: 'mg', label: 'Milligram', symbol: 'mg', toBase: 0.000001 },
      { id: 'g', label: 'Gram', symbol: 'g', toBase: 0.001 },
      { id: 'kg', label: 'Kilogram', symbol: 'kg', toBase: 1 },
      { id: 't', label: 'Metric Tonne', symbol: 't', toBase: 1000 },
      { id: 'oz', label: 'Ounce', symbol: 'oz', toBase: 0.028349523125 },
      { id: 'lb', label: 'Pound', symbol: 'lb', toBase: 0.45359237 },
      { id: 'st', label: 'Stone', symbol: 'st', toBase: 6.35029318 },
    ],
  },
  {
    id: 'temperature',
    name: 'Temperature',
    defaultFrom: 'c',
    defaultTo: 'f',
    units: [
      { id: 'c', label: 'Celsius', symbol: '°C' },
      { id: 'f', label: 'Fahrenheit', symbol: '°F' },
      { id: 'k', label: 'Kelvin', symbol: 'K' },
    ],
  },
  {
    id: 'data',
    name: 'Data Storage (SI & IEC)',
    defaultFrom: 'gb',
    defaultTo: 'gib',
    units: [
      { id: 'bit', label: 'Bit', symbol: 'b', toBase: 0.125 },
      { id: 'B', label: 'Byte', symbol: 'B', toBase: 1 },
      { id: 'kb', label: 'Kilobyte (SI 10³)', symbol: 'KB', toBase: 1_000 },
      { id: 'mb', label: 'Megabyte (SI 10⁶)', symbol: 'MB', toBase: 1_000_000 },
      { id: 'gb', label: 'Gigabyte (SI 10⁹)', symbol: 'GB', toBase: 1_000_000_000 },
      { id: 'tb', label: 'Terabyte (SI 10¹²)', symbol: 'TB', toBase: 1_000_000_000_000 },
      { id: 'kib', label: 'Kibibyte (IEC 2¹⁰)', symbol: 'KiB', toBase: 1024 },
      { id: 'mib', label: 'Mebibyte (IEC 2²⁰)', symbol: 'MiB', toBase: 1_048_576 },
      { id: 'gib', label: 'Gibibyte (IEC 2³⁰)', symbol: 'GiB', toBase: 1_073_741_824 },
      { id: 'tib', label: 'Tebibyte (IEC 2⁴⁰)', symbol: 'TiB', toBase: 1_099_511_627_776 },
    ],
  },
  {
    id: 'speed',
    name: 'Speed',
    defaultFrom: 'kmh',
    defaultTo: 'mph',
    units: [
      { id: 'ms', label: 'Meters / second', symbol: 'm/s', toBase: 1 },
      { id: 'kmh', label: 'Kilometers / hour', symbol: 'km/h', toBase: 1 / 3.6 },
      { id: 'mph', label: 'Miles / hour', symbol: 'mph', toBase: 0.44704 },
      { id: 'kn', label: 'Knot', symbol: 'kn', toBase: 1852 / 3600 },
    ],
  },
  {
    id: 'area',
    name: 'Area',
    defaultFrom: 'sqm',
    defaultTo: 'sqft',
    units: [
      { id: 'sqcm', label: 'Square Centimeter', symbol: 'cm²', toBase: 0.0001 },
      { id: 'sqm', label: 'Square Meter', symbol: 'm²', toBase: 1 },
      { id: 'sqkm', label: 'Square Kilometer', symbol: 'km²', toBase: 1_000_000 },
      { id: 'ha', label: 'Hectare', symbol: 'ha', toBase: 10_000 },
      { id: 'sqft', label: 'Square Foot', symbol: 'ft²', toBase: 0.09290304 },
      { id: 'sqyd', label: 'Square Yard', symbol: 'yd²', toBase: 0.83612736 },
      { id: 'ac', label: 'Acre', symbol: 'ac', toBase: 4046.8564224 },
    ],
  },
  {
    id: 'time',
    name: 'Time',
    defaultFrom: 'hr',
    defaultTo: 'min',
    units: [
      { id: 'ms', label: 'Millisecond', symbol: 'ms', toBase: 0.001 },
      { id: 's', label: 'Second', symbol: 's', toBase: 1 },
      { id: 'min', label: 'Minute', symbol: 'min', toBase: 60 },
      { id: 'hr', label: 'Hour', symbol: 'hr', toBase: 3600 },
      { id: 'day', label: 'Day', symbol: 'd', toBase: 86400 },
      { id: 'wk', label: 'Week', symbol: 'wk', toBase: 604800 },
      { id: 'yr', label: 'Year (365d)', symbol: 'yr', toBase: 31_536_000 },
    ],
  },
];

/**
 * Eliminates IEEE-754 binary rounding tails (`0.30000000000000004` -> `'0.3'`).
 */
export function formatCleanNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Object.is(value, -0) || value === 0) return '0';

  const abs = Math.abs(value);
  if (abs >= 1e15 || (abs > 0 && abs < 1e-7)) {
    return value.toExponential(6).replace(/\.?0+e/, 'e');
  }
  return String(Number(value.toPrecision(12)));
}

function convertTemperature(value: number, from: string, to: string): number {
  if (from === to) return value;
  let celsius: number;
  if (from === 'c') celsius = value;
  else if (from === 'f') celsius = ((value - 32) * 5) / 9;
  else celsius = value - 273.15;

  if (to === 'c') return celsius;
  if (to === 'f') return (celsius * 9) / 5 + 32;
  return celsius + 273.15;
}

export function convertUnitValue(
  rawInput: string,
  categoryId: UnitCategoryId,
  fromUnitId: string,
  toUnitId: string,
): { numeric: number | null; formatted: string; error: string | null } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { numeric: null, formatted: '', error: null };
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { numeric: null, formatted: '', error: 'Enter a valid finite number.' };
  }

  const category = UNIT_CATEGORIES.find((c) => c.id === categoryId);
  if (!category) {
    return { numeric: null, formatted: '', error: 'Unknown unit category.' };
  }

  const fromUnit = category.units.find((u) => u.id === fromUnitId);
  const toUnit = category.units.find((u) => u.id === toUnitId);
  if (!fromUnit || !toUnit) {
    return { numeric: null, formatted: '', error: 'Unknown unit selection.' };
  }

  let out: number;
  if (categoryId === 'temperature') {
    out = convertTemperature(num, fromUnitId, toUnitId);
  } else {
    const base = num * (fromUnit.toBase ?? 1);
    out = base / (toUnit.toBase ?? 1);
  }

  return {
    numeric: out,
    formatted: formatCleanNumber(out),
    error: null,
  };
}
