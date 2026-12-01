/**
 * Formats values serialized by the JavaScript sandbox runner (`/sandbox/js-runner.js`) into
 * console-style text. Pure and dependency-free so it is unit-testable.
 */

export type SerializedValue =
  | { t: 'undefined' }
  | { t: 'null' }
  | { t: 'string'; v: string }
  | { t: 'number'; v: string }
  | { t: 'bigint'; v: string }
  | { t: 'boolean'; v: boolean }
  | { t: 'symbol'; v: string }
  | { t: 'function'; v: string }
  | { t: 'circular' }
  | { t: 'truncated'; v: string }
  | { t: 'promise' }
  | { t: 'error'; v: string; stack?: string }
  | { t: 'date'; v: string }
  | { t: 'regexp'; v: string }
  | { t: 'array'; items: SerializedValue[]; more: number }
  | { t: 'map'; entries: [SerializedValue, SerializedValue][]; more: number }
  | { t: 'set'; items: SerializedValue[]; more: number }
  | { t: 'object'; name: string | null; entries: [string, SerializedValue][]; more: number };

export type ConsoleLevel = 'log' | 'info' | 'debug' | 'warn' | 'error';

export interface ConsoleEntry {
  level: ConsoleLevel | 'system';
  text: string;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const MAX_LINE = 200;

function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

function more(count: number): string[] {
  return count > 0 ? [`… ${count} more`] : [];
}

/** Formats one value. Top-level strings print raw (like `console.log`); nested strings are quoted. */
export function formatSerialized(value: unknown, nested = false, indent = 0): string {
  if (typeof value !== 'object' || value === null || typeof (value as { t?: unknown }).t !== 'string') return String(value);
  const v = value as SerializedValue;
  const pad = '  '.repeat(indent + 1);
  const closePad = '  '.repeat(indent);
  const block = (open: string, parts: string[], close: string): string => {
    if (parts.length === 0) return `${open}${close}`.replace(/\s+/g, ' ').trim() || `${open}${close}`;
    const inline = `${open} ${parts.join(', ')} ${close}`;
    if (inline.length <= MAX_LINE && !inline.includes('\n')) return inline;
    return `${open}\n${parts.map((p) => `${pad}${p}`).join(',\n')}\n${closePad}${close}`;
  };
  switch (v.t) {
    case 'undefined':
      return 'undefined';
    case 'null':
      return 'null';
    case 'string':
      return nested ? quote(v.v) : v.v;
    case 'number':
    case 'bigint':
      return v.t === 'bigint' ? `${v.v}n` : v.v;
    case 'boolean':
      return String(v.v);
    case 'symbol':
      return v.v;
    case 'function':
      return `[Function: ${v.v}]`;
    case 'circular':
      return '[Circular]';
    case 'truncated':
      return `[${v.v}]`;
    case 'promise':
      return 'Promise { <pending> }';
    case 'error':
      return v.stack && !nested ? v.stack : v.v;
    case 'date':
      return v.v;
    case 'regexp':
      return v.v;
    case 'array': {
      const parts = [...v.items.map((item) => formatSerialized(item, true, indent + 1)), ...more(v.more)];
      return parts.length === 0 ? '[]' : block('[', parts, ']');
    }
    case 'set': {
      const parts = [...v.items.map((item) => formatSerialized(item, true, indent + 1)), ...more(v.more)];
      return `Set(${v.items.length + v.more}) ${parts.length === 0 ? '{}' : block('{', parts, '}')}`;
    }
    case 'map': {
      const parts = [...v.entries.map(([k, val]) => `${formatSerialized(k, true, indent + 1)} => ${formatSerialized(val, true, indent + 1)}`), ...more(v.more)];
      return `Map(${v.entries.length + v.more}) ${parts.length === 0 ? '{}' : block('{', parts, '}')}`;
    }
    case 'object': {
      const parts = [
        ...v.entries.map(([key, val]) => `${IDENTIFIER.test(key) ? key : quote(key)}: ${formatSerialized(val, true, indent + 1)}`),
        ...more(v.more),
      ];
      const prefix = v.name ? `${v.name} ` : '';
      return `${prefix}${parts.length === 0 ? '{}' : block('{', parts, '}')}`;
    }
  }
}

/** Joins console arguments with spaces, like browsers do. */
export function formatConsoleArgs(args: readonly unknown[]): string {
  return args.map((arg) => formatSerialized(arg)).join(' ');
}

export const MAX_CONSOLE_ENTRIES = 1000;

/** Appends an entry, keeping at most `MAX_CONSOLE_ENTRIES` (oldest dropped). */
export function appendConsoleEntry(entries: readonly ConsoleEntry[], entry: ConsoleEntry): ConsoleEntry[] {
  const next = [...entries, entry];
  return next.length > MAX_CONSOLE_ENTRIES ? next.slice(next.length - MAX_CONSOLE_ENTRIES) : next;
}
