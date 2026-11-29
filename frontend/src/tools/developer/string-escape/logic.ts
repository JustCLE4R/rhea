export type EscapeFormat = 'json' | 'javascript' | 'regex' | 'sql';
export type EscapeDirection = 'escape' | 'unescape';
export type JsQuoteStyle = 'single' | 'double' | 'backtick';

export interface StringEscapeOptions {
  format: EscapeFormat;
  direction: EscapeDirection;
  wrapInQuotes: boolean;
  jsQuote: JsQuoteStyle;
}

export interface StringEscapeResult {
  output: string;
  error: string | null;
}

export const DEFAULT_STRING_ESCAPE_OPTIONS: StringEscapeOptions = {
  format: 'json',
  direction: 'escape',
  wrapInQuotes: false,
  jsQuote: 'single',
};

export const SAMPLE_STRINGS: Record<EscapeFormat, string> = {
  json: 'Hello "Utilix"!\nPath: C:\\Users\\dev\\config.json\tEmoji: ✨',
  javascript: "It's ${user}'s folder: C:\\Projects\\app\nLine 2\t\"quoted\"",
  regex: 'https://tools.yudistira.dev/api/v1?filter=(a+b)*[0-9]$',
  sql: "SELECT * FROM users WHERE last_name = O'Reilly's AND note = 'line 1'",
};

const JS_QUOTE_CHARS: Record<JsQuoteStyle, string> = {
  single: "'",
  double: '"',
  backtick: '`',
};

function escapeJsonString(input: string, wrapInQuotes: boolean): string {
  const serialized = JSON.stringify(input)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return wrapInQuotes ? serialized : serialized.slice(1, -1);
}

function unescapeJsonString(input: string): StringEscapeResult {
  let body = input;
  if (input.length >= 2 && input.startsWith('"') && input.endsWith('"')) {
    body = input.slice(1, -1);
  }

  let out = '';
  let i = 0;
  while (i < body.length) {
    const ch = body[i] as string;
    if (ch === '"') {
      return {
        output: '',
        error: `Unescaped double quote '"' at position ${i + 1} (expected '\\"').`,
      };
    }
    if (ch === '\\') {
      if (i + 1 >= body.length) {
        return { output: '', error: `Trailing backslash at position ${i + 1}.` };
      }
      const next = body[i + 1] as string;
      switch (next) {
        case '"':
        case '\\':
        case '/':
          out += next;
          i += 2;
          break;
        case 'b':
          out += '\b';
          i += 2;
          break;
        case 'f':
          out += '\f';
          i += 2;
          break;
        case 'n':
          out += '\n';
          i += 2;
          break;
        case 'r':
          out += '\r';
          i += 2;
          break;
        case 't':
          out += '\t';
          i += 2;
          break;
        case 'u': {
          const hex = body.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            return {
              output: '',
              error: `Invalid Unicode escape '\\u${hex}' at position ${i + 1}: expected 4 hex digits.`,
            };
          }
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 6;
          break;
        }
        default:
          return {
            output: '',
            error: `Invalid JSON escape sequence '\\${next}' at position ${i + 1}.`,
          };
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return { output: out, error: null };
}

function escapeJsString(input: string, quoteStyle: JsQuoteStyle, wrapInQuotes: boolean): string {
  const quoteChar = JS_QUOTE_CHARS[quoteStyle];
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] as string;
    const code = ch.charCodeAt(0);
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === quoteChar) {
      out += `\\${quoteChar}`;
    } else if (quoteStyle === 'backtick' && ch === '$' && input[i + 1] === '{') {
      out += '\\${';
      i += 1;
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else if (ch === '\b') {
      out += '\\b';
    } else if (ch === '\f') {
      out += '\\f';
    } else if (ch === '\v') {
      out += '\\v';
    } else if (code === 0) {
      const next = input[i + 1];
      out += next !== undefined && next >= '0' && next <= '9' ? '\\x00' : '\\0';
    } else if (code < 0x20) {
      out += `\\x${code.toString(16).padStart(2, '0')}`;
    } else if (code === 0x2028) {
      out += '\\u2028';
    } else if (code === 0x2029) {
      out += '\\u2029';
    } else {
      out += ch;
    }
  }
  return wrapInQuotes ? `${quoteChar}${out}${quoteChar}` : out;
}

function unescapeJsString(input: string): StringEscapeResult {
  let body = input;
  if (
    input.length >= 2 &&
    ((input.startsWith("'") && input.endsWith("'")) ||
      (input.startsWith('"') && input.endsWith('"')) ||
      (input.startsWith('`') && input.endsWith('`')))
  ) {
    body = input.slice(1, -1);
  }

  let out = '';
  let i = 0;
  while (i < body.length) {
    const ch = body[i] as string;
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    if (i + 1 >= body.length) {
      return { output: '', error: `Trailing backslash at position ${i + 1}.` };
    }
    const next = body[i + 1] as string;
    if (next === '\n') {
      i += 2;
      continue;
    }
    if (next === '\r') {
      i += body[i + 2] === '\n' ? 3 : 2;
      continue;
    }
    switch (next) {
      case 'n':
        out += '\n';
        i += 2;
        break;
      case 'r':
        out += '\r';
        i += 2;
        break;
      case 't':
        out += '\t';
        i += 2;
        break;
      case 'b':
        out += '\b';
        i += 2;
        break;
      case 'f':
        out += '\f';
        i += 2;
        break;
      case 'v':
        out += '\v';
        i += 2;
        break;
      case '0': {
        const afterZero = body[i + 2];
        if (afterZero !== undefined && afterZero >= '0' && afterZero <= '9') {
          return {
            output: '',
            error: `Legacy octal escape at position ${i + 1} is not allowed; use \\x00 instead.`,
          };
        }
        out += '\0';
        i += 2;
        break;
      }
      case 'x': {
        const hex = body.slice(i + 2, i + 4);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
          return {
            output: '',
            error: `Invalid hex escape '\\x${hex}' at position ${i + 1}: expected 2 hex digits.`,
          };
        }
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 4;
        break;
      }
      case 'u': {
        if (body[i + 2] === '{') {
          const closeIdx = body.indexOf('}', i + 3);
          if (closeIdx === -1) {
            return {
              output: '',
              error: `Unterminated Unicode code point escape '\\u{' at position ${i + 1}.`,
            };
          }
          const hex = body.slice(i + 3, closeIdx);
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) {
            return {
              output: '',
              error: `Invalid Unicode code point '\\u{${hex}}' at position ${i + 1}.`,
            };
          }
          const codePoint = Number.parseInt(hex, 16);
          if (codePoint > 0x10ffff) {
            return {
              output: '',
              error: `Unicode code point '\\u{${hex}}' exceeds maximum 0x10FFFF at position ${i + 1}.`,
            };
          }
          out += String.fromCodePoint(codePoint);
          i = closeIdx + 1;
        } else {
          const hex = body.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            return {
              output: '',
              error: `Invalid Unicode escape '\\u${hex}' at position ${i + 1}: expected 4 hex digits.`,
            };
          }
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 6;
        }
        break;
      }
      default:
        // In JS strings, any other escaped character (e.g. \', \", \`, \$) evaluates to the character itself.
        out += next;
        i += 2;
        break;
    }
  }
  return { output: out, error: null };
}

const REGEX_META_CHARS = new Set([
  '\\',
  '^',
  '$',
  '.',
  '*',
  '+',
  '?',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '/',
  '-',
]);

const REGEX_CLASS_ESCAPES = new Set(['d', 'D', 'w', 'W', 's', 'S', 'b', 'B', 'p', 'P', 'k']);

function escapeRegexPattern(input: string, wrapInQuotes: boolean): string {
  let out = '';
  for (const ch of input) {
    if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\v') out += '\\v';
    else if (ch === '\0') out += '\\0';
    else if (REGEX_META_CHARS.has(ch)) out += `\\${ch}`;
    else out += ch;
  }
  return wrapInQuotes ? `/${out}/` : out;
}

function unescapeRegexPattern(input: string): StringEscapeResult {
  let body = input;
  if (input.length >= 2 && input.startsWith('/') && input.endsWith('/')) {
    body = input.slice(1, -1);
  }

  let out = '';
  let i = 0;
  while (i < body.length) {
    const ch = body[i] as string;
    if (ch !== '\\') {
      out += ch;
      i += 1;
      continue;
    }
    if (i + 1 >= body.length) {
      return { output: '', error: `Trailing backslash at position ${i + 1}.` };
    }
    const next = body[i + 1] as string;
    if (REGEX_CLASS_ESCAPES.has(next)) {
      return {
        output: '',
        error: `Cannot unescape regex token '\\${next}' at position ${i + 1}: it represents a character class or assertion, not a single character.`,
      };
    }
    if (next === 'n') {
      out += '\n';
      i += 2;
    } else if (next === 'r') {
      out += '\r';
      i += 2;
    } else if (next === 't') {
      out += '\t';
      i += 2;
    } else if (next === 'f') {
      out += '\f';
      i += 2;
    } else if (next === 'v') {
      out += '\v';
      i += 2;
    } else if (next === '0') {
      out += '\0';
      i += 2;
    } else if (next === 'x') {
      const hex = body.slice(i + 2, i + 4);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
        return {
          output: '',
          error: `Invalid hex escape '\\x${hex}' at position ${i + 1}: expected 2 hex digits.`,
        };
      }
      out += String.fromCharCode(Number.parseInt(hex, 16));
      i += 4;
    } else if (next === 'u') {
      const hex = body.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        return {
          output: '',
          error: `Invalid Unicode escape '\\u${hex}' at position ${i + 1}: expected 4 hex digits.`,
        };
      }
      out += String.fromCharCode(Number.parseInt(hex, 16));
      i += 6;
    } else {
      out += next;
      i += 2;
    }
  }
  return { output: out, error: null };
}

function escapeSqlString(input: string, wrapInQuotes: boolean): StringEscapeResult {
  if (input.includes('\0')) {
    return {
      output: '',
      error: 'SQL string literals cannot contain NUL (\\0) bytes in standard SQL.',
    };
  }
  const escaped = input.replace(/'/g, "''");
  return { output: wrapInQuotes ? `'${escaped}'` : escaped, error: null };
}

function unescapeSqlString(input: string): StringEscapeResult {
  const hasOuterQuotes = input.length >= 2 && input.startsWith("'") && input.endsWith("'");
  const body = hasOuterQuotes ? input.slice(1, -1) : input;

  let out = '';
  let i = 0;
  while (i < body.length) {
    const ch = body[i] as string;
    if (ch === "'") {
      if (body[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      if (hasOuterQuotes) {
        return {
          output: '',
          error: `Unescaped single quote at position ${i + 2} (in SQL, write '' to escape a single quote).`,
        };
      }
    }
    out += ch;
    i += 1;
  }
  return { output: out, error: null };
}

/**
 * Escapes or unescapes a string in the chosen syntax mode. Never throws.
 */
export function convertStringEscape(
  input: string,
  options: StringEscapeOptions = DEFAULT_STRING_ESCAPE_OPTIONS,
): StringEscapeResult {
  if (input === '') return { output: '', error: null };

  const { format, direction, wrapInQuotes, jsQuote } = options;

  if (direction === 'escape') {
    switch (format) {
      case 'json':
        return { output: escapeJsonString(input, wrapInQuotes), error: null };
      case 'javascript':
        return { output: escapeJsString(input, jsQuote, wrapInQuotes), error: null };
      case 'regex':
        return { output: escapeRegexPattern(input, wrapInQuotes), error: null };
      case 'sql':
        return escapeSqlString(input, wrapInQuotes);
    }
  }

  switch (format) {
    case 'json':
      return unescapeJsonString(input);
    case 'javascript':
      return unescapeJsString(input);
    case 'regex':
      return unescapeRegexPattern(input);
    case 'sql':
      return unescapeSqlString(input);
  }
}
