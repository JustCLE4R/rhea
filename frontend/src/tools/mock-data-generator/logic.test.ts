import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOCK_RECORDS_OPTIONS,
  generateLoremIpsum,
  generateMockRecords,
  type RandomSource,
} from './logic';

function fixedSource(): RandomSource {
  let s = 10;
  return (buf) => {
    for (let i = 0; i < buf.length; i += 1) {
      s = (s * 1103515245 + 12345) >>> 0;
      buf[i] = s;
    }
  };
}

describe('mock-data-generator logic', () => {
  it('generates paragraphs, sentences, and words of Lorem Ipsum', () => {
    const paras = generateLoremIpsum({ unit: 'paragraphs', count: 3, startWithClassic: true }, fixedSource());
    expect(paras.startsWith('Lorem ipsum dolor sit amet')).toBe(true);
    expect(paras.split('\n\n')).toHaveLength(3);

    const words = generateLoremIpsum({ unit: 'words', count: 12, startWithClassic: false }, fixedSource());
    expect(words.split(' ')).toHaveLength(12);
  });

  it('generates valid JSON, CSV, and SQL mock datasets deterministically', () => {
    const jsonRes = generateMockRecords(
      { ...DEFAULT_MOCK_RECORDS_OPTIONS, rowCount: 3, format: 'json' },
      fixedSource(),
      1_767_225_600_000,
    );
    expect(jsonRes.error).toBeNull();
    const parsed = JSON.parse(jsonRes.output) as Record<string, unknown>[];
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toHaveProperty('email');

    const csvRes = generateMockRecords(
      { ...DEFAULT_MOCK_RECORDS_OPTIONS, rowCount: 4, format: 'csv' },
      fixedSource(),
    );
    expect(csvRes.error).toBeNull();
    expect(csvRes.output.split('\n')).toHaveLength(5);

    const sqlRes = generateMockRecords(
      { ...DEFAULT_MOCK_RECORDS_OPTIONS, rowCount: 2, format: 'sql', tableName: 'customers' },
      fixedSource(),
    );
    expect(sqlRes.error).toBeNull();
    expect(sqlRes.output).toContain('INSERT INTO customers (');
    expect(sqlRes.output.trim().endsWith(';')).toBe(true);
  });

  it('validates empty fields, invalid row counts, and unsafe SQL table identifiers', () => {
    expect(generateMockRecords({ ...DEFAULT_MOCK_RECORDS_OPTIONS, fields: [] }).error).toMatch(
      /at least one field/,
    );
    expect(generateMockRecords({ ...DEFAULT_MOCK_RECORDS_OPTIONS, rowCount: 0 }).error).toMatch(
      /Row count/,
    );
    expect(
      generateMockRecords({ ...DEFAULT_MOCK_RECORDS_OPTIONS, format: 'sql', tableName: 'users; DROP' })
        .error,
    ).toMatch(/SQL table name/);
  });
});
