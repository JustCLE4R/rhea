import { describe, expect, it } from 'vitest';
import { appendConsoleEntry, type ConsoleEntry, formatConsoleArgs, formatSerialized, MAX_CONSOLE_ENTRIES, type SerializedValue } from './sandbox-console';

const s = (v: string): SerializedValue => ({ t: 'string', v });
const n = (v: number): SerializedValue => ({ t: 'number', v: String(v) });

describe('formatSerialized', () => {
  it('prints primitives like console.log', () => {
    expect(formatSerialized(s('hello'))).toBe('hello');
    expect(formatSerialized(s('hello'), true)).toBe("'hello'");
    expect(formatSerialized(n(42))).toBe('42');
    expect(formatSerialized({ t: 'number', v: '-0' })).toBe('-0');
    expect(formatSerialized({ t: 'bigint', v: '9007199254740993' })).toBe('9007199254740993n');
    expect(formatSerialized({ t: 'boolean', v: false })).toBe('false');
    expect(formatSerialized({ t: 'undefined' })).toBe('undefined');
    expect(formatSerialized({ t: 'null' })).toBe('null');
    expect(formatSerialized({ t: 'symbol', v: 'Symbol(x)' })).toBe('Symbol(x)');
    expect(formatSerialized({ t: 'function', v: 'add' })).toBe('[Function: add]');
  });

  it('formats arrays, objects, maps and sets', () => {
    expect(formatSerialized({ t: 'array', items: [n(1), s('a')], more: 0 })).toBe("[ 1, 'a' ]");
    expect(formatSerialized({ t: 'array', items: [], more: 0 })).toBe('[]');
    expect(formatSerialized({ t: 'object', name: null, entries: [['a', n(1)], ['b-c', s("it's")]], more: 0 })).toBe("{ a: 1, 'b-c': 'it\\'s' }");
    expect(formatSerialized({ t: 'object', name: 'Point', entries: [['x', n(1)]], more: 0 })).toBe('Point { x: 1 }');
    expect(formatSerialized({ t: 'object', name: null, entries: [], more: 0 })).toBe('{}');
    expect(formatSerialized({ t: 'map', entries: [[s('k'), n(2)]], more: 0 })).toBe("Map(1) { 'k' => 2 }");
    expect(formatSerialized({ t: 'set', items: [n(1)], more: 2 })).toBe('Set(3) { 1, … 2 more }');
  });

  it('marks circular and truncated values', () => {
    expect(formatSerialized({ t: 'object', name: null, entries: [['self', { t: 'circular' }]], more: 0 })).toBe('{ self: [Circular] }');
    expect(formatSerialized({ t: 'truncated', v: 'Array(3)' })).toBe('[Array(3)]');
  });

  it('wraps long structures over multiple lines', () => {
    const entries: [string, SerializedValue][] = Array.from({ length: 20 }, (_, i) => [`key${i}`, s('x'.repeat(10))]);
    const text = formatSerialized({ t: 'object', name: null, entries, more: 0 });
    expect(text.split('\n')).toHaveLength(22);
    expect(text.startsWith('{\n  key0:')).toBe(true);
  });

  it('prints error stacks at top level and messages when nested', () => {
    const error: SerializedValue = { t: 'error', v: 'TypeError: boom', stack: 'TypeError: boom\n    at x' };
    expect(formatSerialized(error)).toBe('TypeError: boom\n    at x');
    expect(formatSerialized({ t: 'array', items: [error], more: 0 })).toBe('[ TypeError: boom ]');
  });

  it('tolerates malformed input', () => {
    expect(formatSerialized(undefined)).toBe('undefined');
    expect(formatSerialized({ nope: true })).toBe('[object Object]');
  });
});

describe('formatConsoleArgs', () => {
  it('joins arguments with spaces', () => {
    expect(formatConsoleArgs([s('sum:'), n(3), { t: 'array', items: [n(1)], more: 0 }])).toBe('sum: 3 [ 1 ]');
    expect(formatConsoleArgs([])).toBe('');
  });
});

describe('appendConsoleEntry', () => {
  it('caps the number of entries, dropping the oldest', () => {
    let entries: ConsoleEntry[] = Array.from({ length: MAX_CONSOLE_ENTRIES }, (_, i) => ({ level: 'log' as const, text: String(i) }));
    entries = appendConsoleEntry(entries, { level: 'log', text: 'new' });
    expect(entries).toHaveLength(MAX_CONSOLE_ENTRIES);
    expect(entries[0]?.text).toBe('1');
    expect(entries.at(-1)?.text).toBe('new');
  });
});
