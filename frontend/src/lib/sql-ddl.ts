/**
 * Pure SQL DDL parser (no DOM, no dependencies) shared by the SQL→Entity generator and the
 * Database Schema Visualizer. Understands the common subset of MySQL / PostgreSQL / SQLite /
 * SQL Server `CREATE TABLE` and `ALTER TABLE … ADD [CONSTRAINT] FOREIGN KEY|PRIMARY KEY`.
 * Never throws: problems are reported per statement in `errors`.
 */

export interface DdlReference {
  table: string;
  columns: string[];
  onDelete: string | null;
  onUpdate: string | null;
}

export interface DdlColumn {
  name: string;
  /** Type as written, e.g. `varchar(255)`, `timestamp with time zone`, `int unsigned`. */
  rawType: string;
  /** Lower-cased base type without arguments, e.g. `varchar`, `timestamp with time zone`. */
  baseType: string;
  length: number | null;
  precision: number | null;
  scale: number | null;
  unsigned: boolean;
  isArray: boolean;
  nullable: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
  autoIncrement: boolean;
  unique: boolean;
  references: DdlReference | null;
  enumValues: string[] | null;
  comment: string | null;
}

export interface DdlForeignKey extends DdlReference {
  name: string | null;
  columns: string[];
  /** Referenced table + columns. */
  refTable: string;
  refColumns: string[];
}

export interface DdlTable {
  name: string;
  schema: string | null;
  columns: DdlColumn[];
  primaryKey: string[];
  foreignKeys: DdlForeignKey[];
  uniques: string[][];
  comment: string | null;
}

export interface DdlError {
  message: string;
  line: number;
}

export interface DdlParseResult {
  tables: DdlTable[];
  errors: DdlError[];
}

export type ColumnKind =
  | 'string'
  | 'text'
  | 'int'
  | 'bigint'
  | 'float'
  | 'decimal'
  | 'boolean'
  | 'datetime'
  | 'date'
  | 'time'
  | 'json'
  | 'binary'
  | 'uuid'
  | 'enum'
  | 'unknown';

export const MAX_DDL_LENGTH = 1_000_000;

// -------------------------------------------------------------------------------------------------
// Tokenizer
// -------------------------------------------------------------------------------------------------

type Token =
  | { type: 'word'; value: string; upper: string }
  | { type: 'ident'; value: string } // quoted identifier
  | { type: 'string'; value: string }
  | { type: 'number'; value: string }
  | { type: 'group'; tokens: Token[]; raw: string } // ( … )
  | { type: 'punct'; value: string };

/** Removes `--`, `#` (MySQL) and block comments outside of strings/identifiers, keeping line breaks. */
export function stripSqlComments(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] ?? '';
    const next = sql[i + 1] ?? '';
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = findClosingQuote(sql, i, ch);
      out += sql.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === '[') {
      const end = sql.indexOf(']', i + 1);
      const stop = end === -1 ? sql.length - 1 : end;
      out += sql.slice(i, stop + 1);
      i = stop + 1;
      continue;
    }
    if ((ch === '-' && next === '-') || ch === '#') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      const block = sql.slice(i, end === -1 ? sql.length : end + 2);
      out += block.replace(/[^\n]/g, ' ');
      i = end === -1 ? sql.length : end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function findClosingQuote(sql: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === '\\' && quote === "'") {
      i += 2;
      continue;
    }
    if (ch === quote) {
      if (sql[i + 1] === quote) {
        i += 2; // doubled quote escape
        continue;
      }
      return i;
    }
    i += 1;
  }
  return sql.length - 1;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const stack: { tokens: Token[]; start: number }[] = [];
  let current = tokens;
  while (i < text.length) {
    const ch = text[i] ?? '';
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "'") {
      const end = findClosingQuote(text, i, ch);
      current.push({ type: 'string', value: text.slice(i + 1, end).replace(/''/g, "'").replace(/\\'/g, "'") });
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === '`') {
      const end = findClosingQuote(text, i, ch);
      current.push({ type: 'ident', value: text.slice(i + 1, end).split(ch + ch).join(ch) });
      i = end + 1;
      continue;
    }
    if (ch === '[') {
      const end = text.indexOf(']', i + 1);
      const stop = end === -1 ? text.length : end;
      // `[]` right after a type means array (PostgreSQL), otherwise a SQL Server identifier.
      const inner = text.slice(i + 1, stop);
      if (inner.trim() === '' || /^\d+$/.test(inner.trim())) current.push({ type: 'punct', value: '[]' });
      else current.push({ type: 'ident', value: inner });
      i = stop + 1;
      continue;
    }
    if (ch === '(') {
      stack.push({ tokens: current, start: i });
      current = [];
      i += 1;
      continue;
    }
    if (ch === ')') {
      const frame = stack.pop();
      if (frame) {
        const group: Token = { type: 'group', tokens: current, raw: text.slice(frame.start + 1, i) };
        current = frame.tokens;
        current.push(group);
      }
      i += 1;
      continue;
    }
    const number = /^-?\d+(\.\d+)?/.exec(text.slice(i, i + 40));
    if (number && (ch !== '-' || /\d/.test(text[i + 1] ?? ''))) {
      current.push({ type: 'number', value: number[0] });
      i += number[0].length;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(text.slice(i, i + 256));
    if (word) {
      current.push({ type: 'word', value: word[0], upper: word[0].toUpperCase() });
      i += word[0].length;
      continue;
    }
    if (ch === ':' && text[i + 1] === ':') {
      current.push({ type: 'punct', value: '::' });
      i += 2;
      continue;
    }
    current.push({ type: 'punct', value: ch });
    i += 1;
  }
  // Unclosed parentheses: flatten what we have.
  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) break;
    frame.tokens.push({ type: 'group', tokens: current, raw: text.slice(frame.start + 1) });
    current = frame.tokens;
  }
  return current;
}

function splitTopLevel(tokens: Token[], separator: string): Token[][] {
  const parts: Token[][] = [[]];
  for (const token of tokens) {
    if (token.type === 'punct' && token.value === separator) parts.push([]);
    else parts[parts.length - 1]?.push(token);
  }
  return parts.filter((p) => p.length > 0);
}

const isWord = (t: Token | undefined, ...words: string[]): boolean => t?.type === 'word' && words.includes(t.upper);
const identOf = (t: Token | undefined): string | null => (t?.type === 'word' || t?.type === 'ident' ? t.value : null);

/** Reads `name`, `schema.name`, `db.schema.name` from position `i`. */
function readQualifiedName(tokens: Token[], i: number): { name: string; schema: string | null; next: number } | null {
  const parts: string[] = [];
  let pos = i;
  const first = identOf(tokens[pos]);
  if (!first) return null;
  parts.push(first);
  pos += 1;
  while (tokens[pos]?.type === 'punct' && (tokens[pos] as { value: string }).value === '.') {
    const part = identOf(tokens[pos + 1]);
    if (!part) break;
    parts.push(part);
    pos += 2;
  }
  return { name: parts[parts.length - 1] ?? first, schema: parts.length > 1 ? (parts[parts.length - 2] ?? null) : null, next: pos };
}

function identList(group: Token | undefined): string[] {
  if (group?.type !== 'group') return [];
  return splitTopLevel(group.tokens, ',')
    .map((part) => identOf(part[0]))
    .filter((name): name is string => name !== null);
}

function tokensToText(tokens: Token[]): string {
  return tokens
    .map((t) => {
      switch (t.type) {
        case 'word':
        case 'number':
          return t.value;
        case 'ident':
          return t.value;
        case 'string':
          return `'${t.value.replace(/'/g, "''")}'`;
        case 'group':
          return `(${t.raw.trim()})`;
        case 'punct':
          return t.value;
      }
    })
    .join(' ')
    .replace(/\s+\(/g, '(')
    .replace(/\s*::\s*/g, '::')
    .replace(/\s*\.\s*/g, '.')
    .trim();
}

// -------------------------------------------------------------------------------------------------
// Parsing
// -------------------------------------------------------------------------------------------------

const COLUMN_CONSTRAINT_WORDS = new Set([
  'NOT',
  'NULL',
  'DEFAULT',
  'PRIMARY',
  'UNIQUE',
  'REFERENCES',
  'CHECK',
  'CONSTRAINT',
  'AUTO_INCREMENT',
  'AUTOINCREMENT',
  'GENERATED',
  'IDENTITY',
  'COLLATE',
  'COMMENT',
  'ON',
  'AS',
  'KEY',
]);

function parseReference(tokens: Token[], start: number): { ref: DdlReference; next: number } | null {
  // REFERENCES table [(col, …)] [ON DELETE x] [ON UPDATE y] [MATCH …] [DEFERRABLE …]
  const target = readQualifiedName(tokens, start);
  if (!target) return null;
  let pos = target.next;
  let columns: string[] = [];
  if (tokens[pos]?.type === 'group') {
    columns = identList(tokens[pos]);
    pos += 1;
  }
  let onDelete: string | null = null;
  let onUpdate: string | null = null;
  while (isWord(tokens[pos], 'ON')) {
    const which = tokens[pos + 1];
    const action: string[] = [];
    let p = pos + 2;
    while (isWord(tokens[p], 'CASCADE', 'RESTRICT', 'SET', 'NULL', 'DEFAULT', 'NO', 'ACTION')) {
      action.push((tokens[p] as { upper: string }).upper);
      p += 1;
    }
    if (isWord(which, 'DELETE')) onDelete = action.join(' ') || null;
    if (isWord(which, 'UPDATE')) onUpdate = action.join(' ') || null;
    pos = p;
  }
  return { ref: { table: target.name, columns, onDelete, onUpdate }, next: pos };
}

function parseColumn(tokens: Token[]): DdlColumn | null {
  const name = identOf(tokens[0]);
  if (!name) return null;
  let pos = 1;

  // Type: words (and one argument group) until a constraint keyword.
  const typeTokens: Token[] = [];
  let args: Token | null = null;
  let isArray = false;
  while (pos < tokens.length) {
    const token = tokens[pos];
    if (!token) break;
    if (token.type === 'word' && COLUMN_CONSTRAINT_WORDS.has(token.upper) && !(token.upper === 'KEY' && typeTokens.length === 0)) break;
    // MySQL `CHARACTER SET x` / `CHARSET x` is not part of the type (`CHARACTER VARYING` is).
    if (token.type === 'word' && token.upper === 'CHARACTER' && isWord(tokens[pos + 1], 'SET')) {
      pos += 3;
      continue;
    }
    if (token.type === 'word' && token.upper === 'CHARSET') {
      pos += 2;
      continue;
    }
    if (token.type === 'group') {
      if (args === null) args = token;
      typeTokens.push(token);
      pos += 1;
      continue;
    }
    if (token.type === 'punct' && token.value === '[]') {
      isArray = true;
      pos += 1;
      continue;
    }
    if (token.type === 'word' || token.type === 'ident') {
      typeTokens.push(token);
      pos += 1;
      continue;
    }
    break;
  }

  const words = typeTokens.filter((t): t is Extract<Token, { type: 'word' | 'ident' }> => t.type === 'word' || t.type === 'ident').map((t) => t.value.toLowerCase());
  const unsigned = words.includes('unsigned');
  const baseType = words.filter((w) => w !== 'unsigned' && w !== 'zerofill' && w !== 'signed').join(' ') || 'unknown';
  if (words.includes('array')) isArray = true;

  let length: number | null = null;
  let precision: number | null = null;
  let scale: number | null = null;
  let enumValues: string[] | null = null;
  if (args?.type === 'group') {
    const values = splitTopLevel(args.tokens, ',');
    if (/^(enum|set)$/.test(baseType)) {
      enumValues = values.map((v) => (v[0]?.type === 'string' ? v[0].value : tokensToText(v)));
    } else {
      const nums = values.map((v) => (v[0]?.type === 'number' ? Number(v[0].value) : null));
      if (/^(decimal|numeric|number|dec|money)$/.test(baseType)) {
        precision = nums[0] ?? null;
        scale = nums[1] ?? null;
      } else {
        length = nums[0] ?? null;
      }
    }
  }

  const column: DdlColumn = {
    name,
    rawType: `${tokensToText(typeTokens)}${isArray && !words.includes('array') ? '[]' : ''}` || 'unknown',
    baseType,
    length,
    precision,
    scale,
    unsigned,
    isArray,
    nullable: true,
    defaultValue: null,
    primaryKey: false,
    autoIncrement: /^(serial|bigserial|smallserial|serial4|serial8)$/.test(baseType),
    unique: false,
    references: null,
    enumValues,
    comment: null,
  };
  if (column.autoIncrement) column.nullable = false;

  while (pos < tokens.length) {
    const token = tokens[pos];
    if (!token) break;
    if (isWord(token, 'CONSTRAINT')) {
      pos += 2; // CONSTRAINT name
      continue;
    }
    if (isWord(token, 'NOT') && isWord(tokens[pos + 1], 'NULL')) {
      column.nullable = false;
      pos += 2;
      continue;
    }
    if (isWord(token, 'NULL')) {
      pos += 1;
      continue;
    }
    if (isWord(token, 'PRIMARY') && isWord(tokens[pos + 1], 'KEY')) {
      column.primaryKey = true;
      column.nullable = false;
      pos += 2;
      if (isWord(tokens[pos], 'AUTOINCREMENT')) {
        column.autoIncrement = true;
        pos += 1;
      }
      continue;
    }
    if (isWord(token, 'UNIQUE')) {
      column.unique = true;
      pos += isWord(tokens[pos + 1], 'KEY') ? 2 : 1;
      continue;
    }
    if (isWord(token, 'AUTO_INCREMENT', 'AUTOINCREMENT')) {
      column.autoIncrement = true;
      pos += 1;
      continue;
    }
    if (isWord(token, 'IDENTITY')) {
      column.autoIncrement = true;
      pos += tokens[pos + 1]?.type === 'group' ? 2 : 1;
      continue;
    }
    if (isWord(token, 'GENERATED')) {
      // GENERATED { ALWAYS | BY DEFAULT } AS IDENTITY [(…)] | GENERATED ALWAYS AS (expr) [STORED]
      let p = pos + 1;
      while (isWord(tokens[p], 'ALWAYS', 'BY', 'DEFAULT', 'AS')) p += 1;
      if (isWord(tokens[p], 'IDENTITY')) {
        column.autoIncrement = true;
        p += 1;
      }
      if (tokens[p]?.type === 'group') p += 1;
      if (isWord(tokens[p], 'STORED', 'VIRTUAL')) p += 1;
      pos = p;
      continue;
    }
    if (isWord(token, 'DEFAULT')) {
      const valueTokens: Token[] = [];
      let p = pos + 1;
      while (p < tokens.length) {
        const t = tokens[p];
        if (!t) break;
        if (t.type === 'word' && COLUMN_CONSTRAINT_WORDS.has(t.upper) && valueTokens.length > 0 && t.upper !== 'NULL') break;
        if (t.type === 'word' && t.upper === 'NOT') break;
        valueTokens.push(t);
        p += 1;
        // A single literal/group/function call is the default; stop after it unless a `::cast` follows.
        const after = tokens[p];
        if (!(after?.type === 'punct' && after.value === '::') && !(t.type === 'punct' && t.value === '::') && !(t.type === 'word' && after?.type === 'group')) break;
      }
      column.defaultValue = tokensToText(valueTokens) || null;
      pos = p;
      continue;
    }
    if (isWord(token, 'REFERENCES')) {
      const parsed = parseReference(tokens, pos + 1);
      if (parsed) {
        column.references = parsed.ref;
        pos = parsed.next;
        continue;
      }
    }
    if (isWord(token, 'COMMENT') && tokens[pos + 1]?.type === 'string') {
      column.comment = (tokens[pos + 1] as { value: string }).value;
      pos += 2;
      continue;
    }
    if (isWord(token, 'CHECK') && tokens[pos + 1]?.type === 'group') {
      pos += 2;
      continue;
    }
    if (isWord(token, 'ON') && isWord(tokens[pos + 1], 'UPDATE')) {
      pos += 3; // ON UPDATE CURRENT_TIMESTAMP
      if (tokens[pos]?.type === 'group') pos += 1;
      continue;
    }
    if (isWord(token, 'COLLATE')) {
      pos += 2;
      continue;
    }
    pos += 1;
  }
  return column;
}

function parseTableConstraint(tokens: Token[], table: DdlTable): boolean {
  let pos = 0;
  let constraintName: string | null = null;
  if (isWord(tokens[0], 'CONSTRAINT')) {
    constraintName = identOf(tokens[1]);
    pos = 2;
  }
  const head = tokens[pos];
  if (isWord(head, 'PRIMARY') && isWord(tokens[pos + 1], 'KEY')) {
    let p = pos + 2;
    while (isWord(tokens[p], 'CLUSTERED', 'NONCLUSTERED') || (tokens[p]?.type === 'word' && tokens[p + 1]?.type === 'group' && !isWord(tokens[p], 'KEY'))) p += 1;
    table.primaryKey = identList(tokens.slice(p).find((t) => t.type === 'group'));
    return true;
  }
  if (isWord(head, 'FOREIGN') && isWord(tokens[pos + 1], 'KEY')) {
    let p = pos + 2;
    if (tokens[p]?.type !== 'group') p += 1; // optional index name (MySQL)
    const columns = identList(tokens[p]);
    p += 1;
    if (isWord(tokens[p], 'REFERENCES')) {
      const parsed = parseReference(tokens, p + 1);
      if (parsed) {
        table.foreignKeys.push({
          name: constraintName,
          columns,
          refTable: parsed.ref.table,
          refColumns: parsed.ref.columns,
          table: parsed.ref.table,
          onDelete: parsed.ref.onDelete,
          onUpdate: parsed.ref.onUpdate,
        });
      }
    }
    return true;
  }
  if (isWord(head, 'UNIQUE')) {
    const group = tokens.slice(pos).find((t) => t.type === 'group');
    const cols = identList(group);
    if (cols.length > 0) table.uniques.push(cols);
    return true;
  }
  if (isWord(head, 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL', 'CHECK', 'EXCLUDE', 'PERIOD')) return true;
  return false;
}

function finalizeTable(table: DdlTable): void {
  for (const column of table.columns) {
    if (column.primaryKey && !table.primaryKey.includes(column.name)) table.primaryKey.push(column.name);
    if (column.references) {
      table.foreignKeys.push({
        name: null,
        columns: [column.name],
        refTable: column.references.table,
        refColumns: column.references.columns,
        table: column.references.table,
        onDelete: column.references.onDelete,
        onUpdate: column.references.onUpdate,
      });
    }
  }
  for (const column of table.columns) {
    if (table.primaryKey.includes(column.name)) {
      column.primaryKey = true;
      column.nullable = false;
    }
    if (table.uniques.some((u) => u.length === 1 && u[0] === column.name)) column.unique = true;
  }
}

/** Splits a script into statements on `;` outside quotes, parentheses and `$$` bodies. Returns line numbers. */
function splitStatements(sql: string): { text: string; line: number }[] {
  const statements: { text: string; line: number }[] = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] ?? '';
    if (ch === "'" || ch === '"' || ch === '`') {
      i = findClosingQuote(sql, i, ch) + 1;
      continue;
    }
    if (ch === '$' && sql[i + 1] === '$') {
      const end = sql.indexOf('$$', i + 2);
      i = end === -1 ? sql.length : end + 2;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) {
      statements.push({ text: sql.slice(start, i), line: sql.slice(0, start).split('\n').length });
      start = i + 1;
    }
    i += 1;
  }
  statements.push({ text: sql.slice(start), line: sql.slice(0, start).split('\n').length });
  return statements
    .map((s) => {
      const leading = /^\s*/.exec(s.text)?.[0] ?? '';
      return { text: s.text.trim(), line: s.line + (leading.match(/\n/g)?.length ?? 0) };
    })
    .filter((s) => s.text !== '');
}

export function parseDdl(sql: string): DdlParseResult {
  const result: DdlParseResult = { tables: [], errors: [] };
  if (sql.trim() === '') return result;
  if (sql.length > MAX_DDL_LENGTH) {
    result.errors.push({ message: `Input is larger than ${MAX_DDL_LENGTH.toLocaleString('en-US')} characters.`, line: 1 });
    return result;
  }

  const byName = new Map<string, DdlTable>();
  for (const statement of splitStatements(stripSqlComments(sql))) {
    try {
      const tokens = tokenize(statement.text);
      if (isWord(tokens[0], 'CREATE')) {
        let pos = 1;
        while (isWord(tokens[pos], 'OR', 'REPLACE', 'TEMPORARY', 'TEMP', 'GLOBAL', 'LOCAL', 'UNLOGGED')) pos += 1;
        if (!isWord(tokens[pos], 'TABLE')) continue; // CREATE INDEX / VIEW / TYPE …: ignored
        pos += 1;
        if (isWord(tokens[pos], 'IF') && isWord(tokens[pos + 1], 'NOT') && isWord(tokens[pos + 2], 'EXISTS')) pos += 3;
        const qualified = readQualifiedName(tokens, pos);
        const body = qualified ? tokens[qualified.next] : undefined;
        if (!qualified || body?.type !== 'group') {
          result.errors.push({ message: 'Could not read the table name or column list.', line: statement.line });
          continue;
        }
        const table: DdlTable = { name: qualified.name, schema: qualified.schema, columns: [], primaryKey: [], foreignKeys: [], uniques: [], comment: null };
        for (const item of splitTopLevel(body.tokens, ',')) {
          if (parseTableConstraint(item, table)) continue;
          if (isWord(item[0], 'LIKE')) continue;
          const column = parseColumn(item);
          if (column) table.columns.push(column);
          else result.errors.push({ message: `Could not parse a column in table "${table.name}".`, line: statement.line });
        }
        const rest = tokens.slice(qualified.next + 1);
        const commentIndex = rest.findIndex((t) => isWord(t, 'COMMENT'));
        if (commentIndex !== -1) {
          const value = rest.slice(commentIndex + 1).find((t) => t.type === 'string');
          if (value?.type === 'string') table.comment = value.value;
        }
        finalizeTable(table);
        const key = table.name.toLowerCase();
        if (byName.has(key)) result.errors.push({ message: `Table "${table.name}" is defined more than once; the last definition wins.`, line: statement.line });
        byName.set(key, table);
        continue;
      }
      if (isWord(tokens[0], 'ALTER') && isWord(tokens[1], 'TABLE')) {
        let pos = 2;
        while (isWord(tokens[pos], 'ONLY', 'IF', 'EXISTS')) pos += 1;
        const qualified = readQualifiedName(tokens, pos);
        if (!qualified) continue;
        const table = byName.get(qualified.name.toLowerCase());
        if (!table) continue;
        for (const action of splitTopLevel(tokens.slice(qualified.next), ',')) {
          if (!isWord(action[0], 'ADD')) continue;
          const constraint = action.slice(1);
          if (parseTableConstraint(constraint, table)) {
            for (const column of table.columns) {
              if (table.primaryKey.includes(column.name)) {
                column.primaryKey = true;
                column.nullable = false;
              }
            }
          } else if (!isWord(constraint[0], 'INDEX', 'KEY')) {
            const column = parseColumn(isWord(constraint[0], 'COLUMN') ? constraint.slice(1) : constraint);
            if (column) table.columns.push(column);
          }
        }
      }
    } catch {
      result.errors.push({ message: 'This statement could not be parsed.', line: statement.line });
    }
  }
  result.tables = [...byName.values()];
  return result;
}

/** Maps a column to a portable kind used by code generators. */
export function columnKind(column: Pick<DdlColumn, 'baseType' | 'length' | 'enumValues' | 'precision'>): ColumnKind {
  const t = column.baseType.toLowerCase();
  if (column.enumValues) return 'enum';
  if (/^(tinyint|bit|bool|boolean)$/.test(t) && (t !== 'tinyint' || column.length === 1)) return 'boolean';
  if (/^(bigint|int8|bigserial|serial8)$/.test(t)) return 'bigint';
  if (/^(int|integer|int4|int2|smallint|mediumint|tinyint|serial|serial4|smallserial|year)$/.test(t)) return 'int';
  if (/^(decimal|numeric|dec|money|smallmoney|number)$/.test(t)) return t === 'number' && (column.precision ?? 0) === 0 ? 'int' : 'decimal';
  if (/^(float|float4|float8|real|double|double precision|binary_float|binary_double)$/.test(t)) return 'float';
  if (/^(uuid|uniqueidentifier)$/.test(t)) return 'uuid';
  if (/^(json|jsonb)$/.test(t)) return 'json';
  if (/^(date)$/.test(t)) return 'date';
  if (/^(time|time with time zone|time without time zone|timetz)$/.test(t)) return 'time';
  if (/^(datetime|datetime2|datetimeoffset|smalldatetime|timestamp|timestamptz|timestamp with time zone|timestamp without time zone)$/.test(t)) return 'datetime';
  if (/^(bytea|blob|tinyblob|mediumblob|longblob|binary|varbinary|image|raw)$/.test(t)) return 'binary';
  if (/^(text|tinytext|mediumtext|longtext|clob|ntext|citext)$/.test(t)) return 'text';
  if (/^(varchar|char|character|character varying|nvarchar|nchar|varchar2|nvarchar2|string|inet|cidr|macaddr|xml)$/.test(t)) return 'string';
  return 'unknown';
}

export const SAMPLE_DDL = `-- Sample schema (PostgreSQL / MySQL flavoured)
CREATE TABLE users (
  id          BIGSERIAL PRIMARY KEY,
  email       VARCHAR(255) NOT NULL UNIQUE,
  display_name VARCHAR(100),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  role        VARCHAR(20) NOT NULL DEFAULT 'member',
  created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE TABLE posts (
  id          BIGSERIAL PRIMARY KEY,
  author_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(200) NOT NULL,
  body        TEXT,
  price       DECIMAL(10, 2),
  metadata    JSONB,
  published_at TIMESTAMP NULL
);

CREATE TABLE post_tags (
  post_id BIGINT NOT NULL,
  tag     VARCHAR(50) NOT NULL,
  PRIMARY KEY (post_id, tag),
  CONSTRAINT fk_post FOREIGN KEY (post_id) REFERENCES posts (id)
);
`;
