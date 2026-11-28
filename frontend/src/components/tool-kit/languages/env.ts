import { StreamLanguage, type StreamParser } from '@codemirror/language';

export interface EnvStreamState {
  inQuote: '"' | "'" | '`' | null;
  afterEquals: boolean;
}

export const envStreamParser: StreamParser<EnvStreamState> = {
  name: 'env',
  startState: () => ({ inQuote: null, afterEquals: false }),
  token(stream, state) {
    // Continue multi-line quoted string if open.
    if (state.inQuote !== null) {
      const quote = state.inQuote;
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\' && quote !== "'") {
          stream.next();
          continue;
        }
        if (ch === '$' && quote !== "'") {
          // Highlight interpolation boundaries separately on next call if at start.
          break;
        }
        if (ch === quote) {
          state.inQuote = null;
          return 'string';
        }
      }
      return 'string';
    }

    if (stream.sol()) {
      state.afterEquals = false;
      if (stream.eatSpace()) return null;
      if (stream.peek() === '#') {
        stream.skipToEnd();
        return 'comment';
      }
      if (stream.match(/^export(?=\s)/)) {
        return 'keyword';
      }
    }

    if (stream.eatSpace()) {
      if (state.afterEquals && stream.peek() === '#') {
        stream.skipToEnd();
        return 'comment';
      }
      return null;
    }

    if (!state.afterEquals) {
      if (stream.peek() === '=') {
        stream.next();
        state.afterEquals = true;
        return 'operator';
      }
      if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
        return 'property';
      }
      // Consume invalid characters up to `=` or whitespace.
      stream.next();
      return 'invalid';
    }

    // Value side (`afterEquals === true`)
    const peek = stream.peek();
    if (peek === '#') {
      stream.skipToEnd();
      return 'comment';
    }

    if (peek === '"' || peek === "'" || peek === '`') {
      const quote = stream.next() as '"' | "'" | '`';
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\' && quote !== "'") {
          stream.next();
          continue;
        }
        if (ch === quote) {
          return 'string';
        }
      }
      state.inQuote = quote;
      return 'string';
    }

    if (stream.match(/^\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/)) {
      return 'def';
    }

    if (stream.match(/^(?:true|false)(?=\s*(?:#|$))/i)) {
      return 'bool';
    }

    if (stream.match(/^[+-]?\d+(?:\.\d+)?(?=\s*(?:#|$))/)) {
      return 'number';
    }

    // Read unquoted value chunk until `$` interpolation or whitespace+`#` comment.
    stream.next();
    while (!stream.eol()) {
      const ch = stream.peek();
      if (ch === '$') break;
      if (ch === ' ' || ch === '\t') break;
      stream.next();
    }
    return 'string';
  },
};

export const envLanguage = StreamLanguage.define(envStreamParser);
