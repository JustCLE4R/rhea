import { format } from 'sql-formatter';

export type SqlDialect = 'postgresql' | 'mysql' | 'sqlite' | 'sql';
export type KeywordCase = 'upper' | 'lower' | 'preserve';
export type SqlIndent = '2' | '4' | 'tab';

export interface SqlOptions {
  dialect: SqlDialect;
  keywordCase: KeywordCase;
  indent: SqlIndent;
}

export interface SqlResult {
  output: string;
  error: string | null;
}

export const DIALECT_LABELS: Record<SqlDialect, string> = {
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  sql: 'Standard SQL',
};

export const DEFAULT_SQL_OPTIONS: SqlOptions = { dialect: 'postgresql', keywordCase: 'upper', indent: '2' };

export const SAMPLE_SQL =
  "select u.id, u.name, count(o.id) as order_count from users u left join orders o on o.user_id = u.id where u.created_at >= '2026-01-01' and u.status in ('active','trial') group by u.id, u.name having count(o.id) > 2 order by order_count desc limit 10;";

/** Formats SQL with the dialect-aware `sql-formatter` parser. Never throws. */
export function formatSql(input: string, options: SqlOptions = DEFAULT_SQL_OPTIONS): SqlResult {
  if (input.trim() === '') return { output: '', error: null };
  try {
    const output = format(input, {
      language: options.dialect,
      keywordCase: options.keywordCase,
      tabWidth: options.indent === '4' ? 4 : 2,
      useTabs: options.indent === 'tab',
    });
    return { output: `${output}\n`, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { output: '', error: (message.split('\n')[0] ?? message).replace(/^Parse error:?\s*/i, 'Parse error: ') };
  }
}
