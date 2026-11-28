import { describe, expect, it } from 'vitest';
import { DEFAULT_SQL_OPTIONS, SAMPLE_SQL, formatSql, type SqlOptions } from './logic';

const opts = (overrides: Partial<SqlOptions> = {}): SqlOptions => ({ ...DEFAULT_SQL_OPTIONS, ...overrides });

describe('formatSql', () => {
  it('formats a simple query with uppercase keywords', () => {
    expect(formatSql('select a,b from t where x=1', opts()).output).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1\n');
  });

  it('applies keyword casing', () => {
    expect(formatSql('SELECT a FROM t', opts({ keywordCase: 'lower' })).output).toContain('select\n  a\nfrom');
    expect(formatSql('SeLeCt a FrOm t', opts({ keywordCase: 'preserve' })).output).toContain('SeLeCt');
  });

  it('applies indentation', () => {
    expect(formatSql('select a from t', opts({ indent: '4' })).output).toContain('\n    a\n');
    expect(formatSql('select a from t', opts({ indent: 'tab' })).output).toContain('\n\ta\n');
  });

  it('supports dialect-specific syntax', () => {
    expect(formatSql("select '1'::int, data->>'k' from t", opts({ dialect: 'postgresql' })).error).toBeNull();
    expect(formatSql('select `weird col` from `t`', opts({ dialect: 'mysql' })).output).toContain('`weird col`');
    expect(formatSql('select * from t limit 5 offset 2', opts({ dialect: 'sqlite' })).error).toBeNull();
  });

  it('keeps multiple statements separated', () => {
    const { output } = formatSql('select 1; select 2;', opts());
    expect(output.match(/SELECT/g)).toHaveLength(2);
  });

  it('preserves string literals and Unicode', () => {
    expect(formatSql("select 'héllo, wörld 🚀' as x", opts()).output).toContain("'héllo, wörld 🚀'");
  });

  it('formats the sample', () => {
    const { output, error } = formatSql(SAMPLE_SQL, opts());
    expect(error).toBeNull();
    expect(output).toContain('LEFT JOIN orders o ON o.user_id = u.id');
  });

  it('reports parse errors with location', () => {
    const result = formatSql('select (', opts({ dialect: 'sql' }));
    expect(result.output).toBe('');
    expect(result.error).toMatch(/^Parse error: .*line 1 column/);
  });

  it('returns empty output for empty input', () => {
    expect(formatSql('  \n')).toEqual({ output: '', error: null });
  });
});
