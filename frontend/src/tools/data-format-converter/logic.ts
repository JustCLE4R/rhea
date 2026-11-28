import { dump, load, YAMLException } from 'js-yaml';
import Papa from 'papaparse';
import { parse as parseToml, stringify as stringifyToml, TomlError } from 'smol-toml';

export type DataFormat = 'json' | 'yaml' | 'toml' | 'csv';
export type IndentSize = 2 | 4;

export interface ConvertOptions {
  indent: IndentSize;
}

export interface ParseErrorInfo {
  message: string;
  line?: number;
  column?: number;
}

export interface ConvertResult {
  output: string;
  error: ParseErrorInfo | null;
}

export const FORMAT_LABELS: Record<DataFormat, string> = {
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  csv: 'CSV',
};

export const DEFAULT_CONVERT_OPTIONS: ConvertOptions = { indent: 2 };

export const SAMPLES: Record<DataFormat, string> = {
  json: '{\n  "name": "tools",\n  "version": 1,\n  "enabled": true,\n  "tags": ["dev", "utils"],\n  "owner": { "name": "Ada", "email": "ada@example.com" }\n}',
  yaml: 'name: tools\nversion: 1\nenabled: true\ntags:\n  - dev\n  - utils\nowner:\n  name: Ada\n  email: ada@example.com\n',
  toml: 'name = "tools"\nversion = 1\nenabled = true\ntags = ["dev", "utils"]\n\n[owner]\nname = "Ada"\nemail = "ada@example.com"\n',
  csv: 'id,name,active\n1,Ada,true\n2,Linus,false\n',
};

function lineColumnFromOffset(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

class ConversionError extends Error {
  readonly info: ParseErrorInfo;

  constructor(info: ParseErrorInfo) {
    super(info.message);
    this.info = info;
  }
}

function parseJson(input: string): unknown {
  try {
    return JSON.parse(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const position = /position (\d+)/i.exec(message);
    const lineCol = /line (\d+) column (\d+)/i.exec(message);
    if (lineCol) {
      throw new ConversionError({ message, line: Number(lineCol[1]), column: Number(lineCol[2]) });
    }
    if (position) {
      throw new ConversionError({ message, ...lineColumnFromOffset(input, Number(position[1])) });
    }
    throw new ConversionError({ message });
  }
}

function parseYaml(input: string): unknown {
  try {
    return load(input);
  } catch (error) {
    if (error instanceof YAMLException) {
      throw new ConversionError({
        message: error.reason || error.message,
        line: error.mark ? error.mark.line + 1 : undefined,
        column: error.mark ? error.mark.column + 1 : undefined,
      });
    }
    throw error;
  }
}

function parseTomlInput(input: string): unknown {
  try {
    return parseToml(input);
  } catch (error) {
    if (error instanceof TomlError) {
      throw new ConversionError({
        message: error.message.split('\n')[0] ?? error.message,
        line: error.line,
        column: error.column,
      });
    }
    throw error;
  }
}

function parseCsv(input: string): unknown {
  const result = Papa.parse<Record<string, unknown>>(input.trim(), {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  const firstError = result.errors[0];
  if (firstError) {
    // Papa rows are 0-based data rows; +2 accounts for the header line and 1-based numbering.
    throw new ConversionError({
      message: firstError.message,
      line: typeof firstError.row === 'number' ? firstError.row + 2 : undefined,
    });
  }
  return result.data;
}

/** Parses text in the given format into plain JS values. Throws `ConversionError`. */
export function parseData(input: string, format: DataFormat): unknown {
  switch (format) {
    case 'json':
      return parseJson(input);
    case 'yaml':
      return parseYaml(input);
    case 'toml':
      return parseTomlInput(input);
    case 'csv':
      return parseCsv(input);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** CSV cells must be scalars; nested values are embedded as JSON text. */
function toCsvCell(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

function serializeCsv(value: unknown): string {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return '';
  if (!rows.every(isPlainObject)) {
    throw new ConversionError({
      message: 'CSV output needs a list of objects (rows), e.g. [{"id":1,"name":"Ada"}].',
    });
  }
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const data = rows.map((row) => columns.map((column) => toCsvCell(row[column])));
  return Papa.unparse({ fields: columns, data });
}

/** Returns the path of the first null/undefined value, e.g. `owner.email` or `tags[2]`. */
export function findNullPath(value: unknown, path = ''): string | null {
  if (value === null || value === undefined) return path || '(root)';
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const found = findNullPath(value[i], `${path}[${i}]`);
      if (found) return found;
    }
  } else if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      const found = findNullPath(child, path ? `${path}.${key}` : key);
      if (found) return found;
    }
  }
  return null;
}

function serializeToml(value: unknown): string {
  if (!isPlainObject(value)) {
    throw new ConversionError({
      message: 'TOML needs a top-level table (an object). Wrap arrays in a key, e.g. {"items": [...]}.',
    });
  }
  // smol-toml silently drops null-valued keys; refuse instead of losing data.
  const nullPath = findNullPath(value);
  if (nullPath) {
    throw new ConversionError({
      message: `TOML cannot represent null values (found at "${nullPath}"). Remove it or use a placeholder value.`,
    });
  }
  try {
    return stringifyToml(value);
  } catch (error) {
    throw new ConversionError({ message: error instanceof Error ? error.message : String(error) });
  }
}

/** Serialises JS values into the given format. Throws `ConversionError`. */
export function serializeData(value: unknown, format: DataFormat, options: ConvertOptions): string {
  switch (format) {
    case 'json':
      return JSON.stringify(value, null, options.indent);
    case 'yaml':
      return dump(value, { indent: options.indent });
    case 'toml':
      return serializeToml(value);
    case 'csv':
      return serializeCsv(value);
  }
}

/** Converts `input` from one format to another. Never throws. */
export function convertData(
  input: string,
  from: DataFormat,
  to: DataFormat,
  options: ConvertOptions = DEFAULT_CONVERT_OPTIONS,
): ConvertResult {
  if (input.trim() === '') return { output: '', error: null };
  try {
    const value = parseData(input, from);
    const output = serializeData(value, to, options);
    return { output: output.endsWith('\n') || output === '' ? output : `${output}\n`, error: null };
  } catch (error) {
    if (error instanceof ConversionError) return { output: '', error: error.info };
    return { output: '', error: { message: error instanceof Error ? error.message : String(error) } };
  }
}

export function formatParseError(error: ParseErrorInfo, format: DataFormat): string {
  const where =
    error.line !== undefined
      ? `Line ${error.line}${error.column !== undefined ? `, column ${error.column}` : ''}: `
      : '';
  return `${FORMAT_LABELS[format]} error. ${where}${error.message}`;
}
