import { describe, expect, it } from 'vitest';
import { SAMPLES, convertData, findNullPath, formatParseError, parseData, type DataFormat } from './logic';

const FORMATS: DataFormat[] = ['json', 'yaml', 'toml', 'csv'];

describe('convertData', () => {
  it('returns empty output for empty input', () => {
    expect(convertData('', 'json', 'yaml')).toEqual({ output: '', error: null });
    expect(convertData('   \n', 'yaml', 'json')).toEqual({ output: '', error: null });
  });

  it('converts JSON to YAML and back', () => {
    const yaml = convertData('{"a":1,"b":["x","y"],"c":{"d":true}}', 'json', 'yaml');
    expect(yaml.error).toBeNull();
    expect(yaml.output).toContain('a: 1');
    expect(yaml.output).toContain('d: true');
    const json = convertData(yaml.output, 'yaml', 'json');
    expect(JSON.parse(json.output)).toEqual({ a: 1, b: ['x', 'y'], c: { d: true } });
  });

  it('converts JSON to TOML and back', () => {
    const toml = convertData('{"title":"x","owner":{"name":"Ada"},"ports":[80,443]}', 'json', 'toml');
    expect(toml.error).toBeNull();
    expect(toml.output).toContain('title = "x"');
    expect(toml.output).toContain('[owner]');
    expect(JSON.parse(convertData(toml.output, 'toml', 'json').output)).toEqual({
      title: 'x',
      owner: { name: 'Ada' },
      ports: [80, 443],
    });
  });

  it('converts CSV rows to JSON with typed values', () => {
    const json = convertData('id,name,active\n1,Ada,true\n2,"Lovelace, A",false\n', 'csv', 'json');
    expect(JSON.parse(json.output)).toEqual([
      { id: 1, name: 'Ada', active: true },
      { id: 2, name: 'Lovelace, A', active: false },
    ]);
  });

  it('converts JSON rows to CSV, unioning columns and embedding nested values as JSON', () => {
    const csv = convertData('[{"a":1,"b":{"x":1}},{"a":2,"c":"z"}]', 'json', 'csv');
    expect(csv.error).toBeNull();
    expect(csv.output.trim().split(/\r?\n/)).toEqual(['a,b,c', '1,"{""x"":1}",', '2,,z']);
  });

  it('applies the indent option', () => {
    expect(convertData('{"a":{"b":1}}', 'json', 'json', { indent: 4 }).output).toBe('{\n    "a": {\n        "b": 1\n    }\n}\n');
    expect(convertData('{"a":{"b":1}}', 'json', 'yaml', { indent: 4 }).output).toBe('a:\n    b: 1\n');
  });

  it.each(FORMATS)('round-trips the %s sample through JSON', (format) => {
    const json = convertData(SAMPLES[format], format, 'json');
    expect(json.error).toBeNull();
    const back = convertData(json.output, 'json', format);
    expect(back.error).toBeNull();
    expect(parseData(back.output, format)).toEqual(parseData(SAMPLES[format], format));
  });

  it('preserves Unicode', () => {
    const yaml = convertData('{"emoji":"🚀","text":"héllo"}', 'json', 'yaml');
    expect(JSON.parse(convertData(yaml.output, 'yaml', 'json').output)).toEqual({ emoji: '🚀', text: 'héllo' });
  });
});

describe('errors', () => {
  it('reports YAML errors with 1-based line and column', () => {
    const { error } = convertData('a: [1,\nb: 2', 'yaml', 'json');
    expect(error).toMatchObject({ line: 2, column: 1 });
  });

  it('reports TOML errors with line and column', () => {
    const { error } = convertData('a = \n', 'toml', 'json');
    expect(error?.message).toMatch(/invalid/i);
    expect(error?.line).toBe(1);
  });

  it('reports JSON errors', () => {
    const { output, error } = convertData('{"a":}', 'json', 'yaml');
    expect(output).toBe('');
    expect(error?.message).toBeTruthy();
  });

  it('rejects non-table values for TOML output with a hint', () => {
    expect(convertData('[1,2]', 'json', 'toml').error?.message).toMatch(/top-level table/);
  });

  it('rejects null values for TOML output instead of silently dropping them', () => {
    expect(convertData('{"a":1,"b":null}', 'json', 'toml').error?.message).toMatch(/null values \(found at "b"\)/);
    expect(convertData('{"t":{"list":[1,null]}}', 'json', 'toml').error?.message).toMatch(/"t\.list\[1\]"/);
  });

  it('finds null paths', () => {
    expect(findNullPath({ a: { b: [1, null] } })).toBe('a.b[1]');
    expect(findNullPath({ a: 1 })).toBeNull();
  });

  it('rejects scalar values for CSV output', () => {
    expect(convertData('[1,2,3]', 'json', 'csv').error?.message).toMatch(/list of objects/);
  });

  it('formats errors with location', () => {
    expect(formatParseError({ message: 'bad', line: 2, column: 3 }, 'yaml')).toBe('YAML error. Line 2, column 3: bad');
    expect(formatParseError({ message: 'bad' }, 'csv')).toBe('CSV error. bad');
  });
});
