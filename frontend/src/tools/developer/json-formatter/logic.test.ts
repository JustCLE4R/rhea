import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FORMAT_OPTIONS,
  SAMPLE_JSON,
  formatJson,
  formatJsonError,
  getLineColumn,
  locateJsonError,
  sortKeysDeep,
  type FormatOptions,
} from './logic';

const opts = (overrides: Partial<FormatOptions> = {}): FormatOptions => ({
  ...DEFAULT_FORMAT_OPTIONS,
  ...overrides,
});

describe('formatJson', () => {
  it('pretty-prints objects with 2-space indentation by default', () => {
    expect(formatJson('{"a":1,"b":[1,2]}')).toEqual({
      output: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}',
      error: null,
    });
  });

  it('supports 4-space and tab indentation', () => {
    expect(formatJson('{"a":1}', opts({ indent: '4' })).output).toBe('{\n    "a": 1\n}');
    expect(formatJson('{"a":1}', opts({ indent: 'tab' })).output).toBe('{\n\t"a": 1\n}');
  });

  it('formats nested arrays and objects', () => {
    const { output, error } = formatJson('[[1,[2,[3]]],{"x":{"y":{"z":null}}}]');
    expect(error).toBeNull();
    expect(JSON.parse(output)).toEqual([[1, [2, [3]]], { x: { y: { z: null } } }]);
    expect(output.split('\n')).toHaveLength(18);
  });

  it('minifies and ignores the indent option', () => {
    const input = '{\n  "a" : 1,\n  "b" : [ true, false ]\n}';
    expect(formatJson(input, opts({ minify: true, indent: '4' })).output).toBe('{"a":1,"b":[true,false]}');
  });

  it('sorts keys deeply while preserving array order', () => {
    const { output } = formatJson('{"b":1,"a":{"d":[3,1,2],"c":true}}', opts({ sortKeys: true, minify: true }));
    expect(output).toBe('{"a":{"c":true,"d":[3,1,2]},"b":1}');
  });

  it('accepts top-level primitives', () => {
    expect(formatJson('42').output).toBe('42');
    expect(formatJson('"text"').output).toBe('"text"');
    expect(formatJson('null').output).toBe('null');
  });

  it('preserves unicode characters', () => {
    expect(formatJson('{"emoji":"🚀","text":"héllo"}', opts({ minify: true })).output).toBe(
      '{"emoji":"🚀","text":"héllo"}',
    );
  });

  it('returns empty output and no error for empty or whitespace-only input', () => {
    expect(formatJson('')).toEqual({ output: '', error: null });
    expect(formatJson('  \n\t ')).toEqual({ output: '', error: null });
  });

  it('strips a leading byte order mark', () => {
    expect(formatJson('﻿{"a":1}', opts({ minify: true }))).toEqual({ output: '{"a":1}', error: null });
  });

  it('formats the bundled sample', () => {
    expect(formatJson(SAMPLE_JSON).error).toBeNull();
  });

  it('reports invalid JSON with line and column', () => {
    const { output, error } = formatJson('{\n  "a": 1\n  "b": 2\n}');
    expect(output).toBe('');
    expect(error).toMatchObject({ line: 3, column: 3 });
    expect(error?.message).toMatch(/Expected ',' or '}'/);
  });

  it.each([
    ['{"a":1,}', /Trailing comma/, 1, 7],
    ['[1,2,]', /Trailing comma/, 1, 5],
    ["{'a':1}", /double quotes/, 1, 2],
    ['{"a":"unterminated}', /Unterminated string/, 1, 6],
    ['{"a" 1}', /Expected ':'/, 1, 6],
    ['{"a":1} extra', /after the end/, 1, 9],
    ['[1, undefined]', /expected a value/, 1, 5],
    ['{"a":', /end of input/, 1, 6],
    ['{"a":"\\x"}', /Invalid escape/, 1, 7],
    ['{"a":01}', /Expected ',' or '}'/, 1, 7],
  ])('describes %s', (input, message, line, column) => {
    const { error } = formatJson(input);
    expect(error?.message).toMatch(message);
    expect(error).toMatchObject({ line, column });
  });
});

describe('locateJsonError', () => {
  it('returns null for valid JSON', () => {
    expect(locateJsonError('{"a":[1,2,{"b":"c\\n\\u00e9"}],"d":-1.5e3}')).toBeNull();
  });

  it('rejects raw control characters inside strings', () => {
    expect(locateJsonError('"line\nbreak"')?.message).toMatch(/control character/);
  });
});

describe('sortKeysDeep', () => {
  it('keeps "__proto__" as an own property instead of changing the prototype', () => {
    const parsed: unknown = JSON.parse('{"z":1,"__proto__":{"polluted":true}}');
    const sorted = sortKeysDeep(parsed) as Record<string, unknown>;
    expect(Object.keys(sorted)).toEqual(['__proto__', 'z']);
    expect(Object.getPrototypeOf(sorted)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('returns primitives unchanged', () => {
    expect(sortKeysDeep(5)).toBe(5);
    expect(sortKeysDeep(null)).toBeNull();
  });
});

describe('helpers', () => {
  it('converts offsets to line/column', () => {
    expect(getLineColumn('ab\ncd', 0)).toEqual({ line: 1, column: 1 });
    expect(getLineColumn('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
  });

  it('formats errors with or without a location', () => {
    expect(formatJsonError({ message: 'Oops', line: 2, column: 4 })).toBe('Line 2, column 4: Oops');
    expect(formatJsonError({ message: 'Oops' })).toBe('Oops');
  });
});
