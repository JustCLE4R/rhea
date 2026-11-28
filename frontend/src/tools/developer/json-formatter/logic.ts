export type IndentOption = '2' | '4' | 'tab';

export interface FormatOptions {
  indent: IndentOption;
  minify: boolean;
  sortKeys: boolean;
}

export interface JsonErrorInfo {
  message: string;
  /** 1-based line number of the problem, when known. */
  line?: number;
  /** 1-based column number of the problem, when known. */
  column?: number;
  /** 0-based character offset of the problem, when known. */
  position?: number;
}

export interface FormatResult {
  output: string;
  error: JsonErrorInfo | null;
}

export const DEFAULT_FORMAT_OPTIONS: FormatOptions = {
  indent: '2',
  minify: false,
  sortKeys: false,
};

export const SAMPLE_JSON = `{"name":"tools-platform","version":"1.0.0","private":true,"tools":[{"slug":"json-formatter","category":"developer","tags":["json","format"]},{"slug":"base64-codec","category":"developer","tags":["encode","decode"]}],"limits":{"maxRecentTools":8,"theme":"system"},"nullable":null,"ratio":0.75,"unicode":"héllo wörld ✨"}`;

const INDENT_STRINGS: Record<IndentOption, string> = {
  '2': '  ',
  '4': '    ',
  tab: '\t',
};

/**
 * Recursively sorts object keys (code-point order). Arrays keep their order.
 * Uses `Object.fromEntries` so a `"__proto__"` key stays an own data property.
 */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeysDeep((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** Converts a 0-based offset into 1-based line/column numbers. */
export function getLineColumn(text: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10 /* \n */) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

class JsonSyntaxError extends Error {
  readonly position: number;

  constructor(message: string, position: number) {
    super(message);
    this.position = position;
  }
}

/**
 * Minimal strict JSON scanner used only to locate syntax errors.
 * `JSON.parse` messages differ between engines (Safari omits positions entirely),
 * so we re-scan invalid input to produce consistent, human-readable diagnostics.
 * Returns `null` if no problem was found.
 */
export function locateJsonError(text: string): { message: string; position: number } | null {
  let i = 0;
  const length = text.length;

  const describe = (at: number): string => {
    if (at >= length) return 'end of input';
    const char = text[at] ?? '';
    if (char === '\n') return 'a line break';
    return `'${char}'`;
  };

  const fail = (message: string, at: number = i): never => {
    throw new JsonSyntaxError(message, at);
  };

  const skipWhitespace = () => {
    while (i < length) {
      const char = text[i];
      if (char === ' ' || char === '\t' || char === '\n' || char === '\r') i += 1;
      else break;
    }
  };

  const parseString = () => {
    const start = i;
    i += 1; // opening quote
    while (true) {
      if (i >= length) fail('Unterminated string: missing closing double quote', start);
      const char = text[i] ?? '';
      if (char === '"') {
        i += 1;
        return;
      }
      if (char === '\\') {
        const next = text[i + 1];
        if (next !== undefined && '"\\/bfnrt'.includes(next)) {
          i += 2;
        } else if (next === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
            fail('Invalid unicode escape: expected \\u followed by 4 hex digits');
          }
          i += 6;
        } else {
          fail(`Invalid escape sequence '\\${next ?? ''}' in string`);
        }
      } else if (char.charCodeAt(0) < 0x20) {
        fail('Unescaped control character in string (line breaks must be written as \\n)');
      } else {
        i += 1;
      }
    }
  };

  const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

  const parseNumber = () => {
    numberPattern.lastIndex = i;
    const match = numberPattern.exec(text);
    if (!match) fail('Invalid number');
    i += match ? match[0].length : 0;
    const next = text[i];
    if (next === '.' || next === 'e' || next === 'E') fail('Invalid number format');
  };

  const parseValue = (): void => {
    skipWhitespace();
    const char = text[i];
    if (char === '{') return parseObject();
    if (char === '[') return parseArray();
    if (char === '"') return parseString();
    if (char === '-' || (char !== undefined && char >= '0' && char <= '9')) return parseNumber();
    for (const literal of ['true', 'false', 'null']) {
      if (text.startsWith(literal, i)) {
        i += literal.length;
        return;
      }
    }
    if (char === "'") fail('Strings must use double quotes, not single quotes');
    if (i >= length) fail('Unexpected end of input: expected a value');
    fail(`Unexpected ${describe(i)}: expected a value`);
  };

  const parseObject = () => {
    i += 1; // {
    skipWhitespace();
    if (text[i] === '}') {
      i += 1;
      return;
    }
    while (true) {
      skipWhitespace();
      if (text[i] === "'") fail('Property names must use double quotes, not single quotes');
      if (text[i] !== '"') fail(`Expected a property name in double quotes but found ${describe(i)}`);
      parseString();
      skipWhitespace();
      if (text[i] !== ':') fail(`Expected ':' after property name but found ${describe(i)}`);
      i += 1;
      parseValue();
      skipWhitespace();
      if (text[i] === ',') {
        const commaAt = i;
        i += 1;
        skipWhitespace();
        if (text[i] === '}') fail('Trailing comma is not allowed in JSON', commaAt);
        continue;
      }
      if (text[i] === '}') {
        i += 1;
        return;
      }
      fail(`Expected ',' or '}' after property value but found ${describe(i)}`);
    }
  };

  const parseArray = () => {
    i += 1; // [
    skipWhitespace();
    if (text[i] === ']') {
      i += 1;
      return;
    }
    while (true) {
      parseValue();
      skipWhitespace();
      if (text[i] === ',') {
        const commaAt = i;
        i += 1;
        skipWhitespace();
        if (text[i] === ']') fail('Trailing comma is not allowed in JSON', commaAt);
        continue;
      }
      if (text[i] === ']') {
        i += 1;
        return;
      }
      fail(`Expected ',' or ']' after array item but found ${describe(i)}`);
    }
  };

  try {
    parseValue();
    skipWhitespace();
    if (i < length) fail(`Unexpected ${describe(i)} after the end of the JSON value`);
    return null;
  } catch (error) {
    if (error instanceof JsonSyntaxError) return { message: error.message, position: error.position };
    // e.g. stack overflow on absurdly deep nesting: let the caller fall back to the engine message.
    return null;
  }
}

/** Extracts a position from engine-specific `JSON.parse` messages (fallback only). */
function parseEngineError(input: string, error: unknown): JsonErrorInfo {
  const message = error instanceof Error ? error.message : String(error);
  const lineColumn = /line (\d+) column (\d+)/i.exec(message);
  if (lineColumn) {
    return { message, line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = /position (\d+)/i.exec(message);
  if (position) {
    const offset = Number(position[1]);
    return { message, position: offset, ...getLineColumn(input, offset) };
  }
  return { message };
}

export function describeJsonError(input: string, error: unknown): JsonErrorInfo {
  const located = locateJsonError(input);
  if (located) {
    return {
      message: located.message,
      position: located.position,
      ...getLineColumn(input, located.position),
    };
  }
  return parseEngineError(input, error);
}

/** Formats a JSON error for display, e.g. "Line 3, column 5: Expected ':' ...". */
export function formatJsonError(error: JsonErrorInfo): string {
  if (error.line !== undefined && error.column !== undefined) {
    return `Line ${error.line}, column ${error.column}: ${error.message}`;
  }
  return error.message;
}

/** Parses and re-serializes JSON according to the options. Never throws. */
export function formatJson(input: string, options: FormatOptions = DEFAULT_FORMAT_OPTIONS): FormatResult {
  // Strip a UTF-8 BOM, which JSON.parse rejects but editors sometimes add.
  const source = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (source.trim() === '') return { output: '', error: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    return { output: '', error: describeJsonError(source, error) };
  }

  const value = options.sortKeys ? sortKeysDeep(parsed) : parsed;
  const output = options.minify
    ? JSON.stringify(value)
    : JSON.stringify(value, null, INDENT_STRINGS[options.indent]);

  return { output, error: null };
}
