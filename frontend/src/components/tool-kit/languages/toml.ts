import { StreamLanguage, type StreamParser } from '@codemirror/language';

export interface TomlStreamState {
  multilineQuote: '"""' | "'''" | null;
  afterEquals: boolean;
  braceDepth: number;
}

export const tomlStreamParser: StreamParser<TomlStreamState> = {
  name: 'toml',
  startState: () => ({ multilineQuote: null, afterEquals: false, braceDepth: 0 }),
  token(stream, state) {
    if (state.multilineQuote !== null) {
      const delim = state.multilineQuote;
      while (!stream.eol()) {
        if (stream.match(delim)) {
          state.multilineQuote = null;
          return 'string';
        }
        const ch = stream.next();
        if (ch === '\\' && delim === '"""') {
          stream.next();
        }
      }
      return 'string';
    }

    if (stream.sol() && state.braceDepth === 0) {
      state.afterEquals = false;
    }

    if (stream.eatSpace()) return null;

    const peek = stream.peek();
    if (peek === '#') {
      stream.skipToEnd();
      return 'comment';
    }

    // Table headers `[section]` and `[[array_of_tables]]` at line start
    if (stream.sol() && !state.afterEquals && state.braceDepth === 0 && peek === '[') {
      if (stream.match(/^\[\[[^\]\n]+\]\]/) || stream.match(/^\[[^\]\n]+\]/)) {
        return 'header';
      }
    }

    // Strings (multiline `"""` / `'''` and single-line `"` / `'`)
    if (stream.match('"""')) {
      state.multilineQuote = '"""';
      while (!stream.eol()) {
        if (stream.match('"""')) {
          state.multilineQuote = null;
          break;
        }
        if (stream.next() === '\\') stream.next();
      }
      return 'string';
    }

    if (stream.match("'''")) {
      state.multilineQuote = "'''";
      while (!stream.eol()) {
        if (stream.match("'''")) {
          state.multilineQuote = null;
          break;
        }
        stream.next();
      }
      return 'string';
    }

    if (peek === '"' || peek === "'") {
      const quote = stream.next();
      const isKey = !state.afterEquals;
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\' && quote === '"') {
          stream.next();
          continue;
        }
        if (ch === quote) {
          return isKey ? 'property' : 'string';
        }
      }
      return 'invalid';
    }

    if (!state.afterEquals) {
      if (peek === '=') {
        stream.next();
        state.afterEquals = true;
        return 'operator';
      }
      if (peek === '.') {
        stream.next();
        return 'punctuation';
      }
      if (stream.match(/^[A-Za-z0-9_-]+/)) {
        return 'property';
      }
    }

    if (peek === '{' || peek === '[') {
      stream.next();
      state.braceDepth += 1;
      if (peek === '{') state.afterEquals = false;
      return 'bracket';
    }

    if (peek === '}' || peek === ']') {
      stream.next();
      state.braceDepth = Math.max(0, state.braceDepth - 1);
      return 'bracket';
    }

    if (peek === ',') {
      stream.next();
      // Inside `{ a = 1, b = 2 }`, a comma starts the next inline key.
      return 'punctuation';
    }

    if (peek === '=') {
      stream.next();
      state.afterEquals = true;
      return 'operator';
    }

    // Booleans
    if (stream.match(/^(?:true|false)\b/)) {
      return 'bool';
    }

    // RFC 3339 date-time / local date / local time
    if (
      stream.match(
        /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?/,
      ) ||
      stream.match(/^\d{2}:\d{2}:\d{2}(?:\.\d+)?/)
    ) {
      return 'number';
    }

    // Hex / octal / binary / float / integer / inf / nan
    if (
      stream.match(/^[+-]?(?:inf|nan)\b/) ||
      stream.match(/^0x[0-9a-fA-F][0-9a-fA-F_]*/) ||
      stream.match(/^0o[0-7][0-7_]*/) ||
      stream.match(/^0b[01][01_]*/) ||
      stream.match(/^[+-]?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?/)
    ) {
      return 'number';
    }

    stream.next();
    return null;
  },
};

export const tomlLanguage = StreamLanguage.define(tomlStreamParser);
