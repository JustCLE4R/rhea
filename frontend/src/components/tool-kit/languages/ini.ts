import { StreamLanguage, type StreamParser } from '@codemirror/language';

export interface IniStreamState {
  /** The previous value line ended with a backslash, so this line continues it (systemd, php.ini). */
  continued: boolean;
  afterEquals: boolean;
  inQuote: '"' | "'" | null;
}

/**
 * INI-style files: `[section]` headers, `key=value` pairs, and `#` / `;` comments that start a
 * line (as systemd units, `.conf` and `.ini` files write them). A trailing `\` continues a value.
 */
export const iniStreamParser: StreamParser<IniStreamState> = {
  name: 'ini',
  startState: () => ({ continued: false, afterEquals: false, inQuote: null }),
  token(stream, state) {
    if (stream.sol()) {
      if (state.continued) {
        state.afterEquals = true;
      } else {
        state.afterEquals = false;
        state.inQuote = null;
      }
      state.continued = false;
      if (!state.afterEquals) {
        if (stream.eatSpace()) return null;
        const first = stream.peek();
        if (first === '#' || first === ';') {
          stream.skipToEnd();
          return 'comment';
        }
        if (first === '[') {
          if (stream.match(/^\[[^\]\n]*\]?/)) return 'header';
        }
      }
    }

    if (stream.eatSpace()) return null;

    if (!state.afterEquals) {
      if (stream.peek() === '=') {
        stream.next();
        state.afterEquals = true;
        return 'operator';
      }
      if (stream.match(/^[^=\s[\]#;][^=\s]*/)) return 'property';
      stream.next();
      return 'invalid';
    }

    // Value side.
    if (stream.match(/^\\$/)) {
      state.continued = true;
      return 'operator';
    }
    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
      const quote = stream.next() as '"' | "'";
      state.inQuote = quote;
      while (!stream.eol()) {
        const c = stream.next();
        if (c === '\\') {
          if (stream.eol()) {
            state.continued = true;
          } else {
            stream.next();
          }
          continue;
        }
        if (c === quote) {
          state.inQuote = null;
          break;
        }
      }
      return 'string';
    }
    if (stream.match(/^\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/)) return 'def';
    if (stream.match(/^%[A-Za-z%]/)) return 'atom';
    if (stream.match(/^(?:true|false|yes|no|on|off)(?=\s|$)/i)) return 'bool';
    if (stream.match(/^[+-]?\d+(?:\.\d+)?(?:[a-zA-Z]{1,5})?(?=\s|$)/)) return 'number';

    // Plain word; a trailing backslash continues the value on the next line.
    stream.next();
    while (!stream.eol()) {
      const c = stream.peek();
      if (c === ' ' || c === '\t' || c === '$' || c === '%' || c === '"' || c === "'") break;
      if (c === '\\' && stream.match(/^\\$/)) {
        state.continued = true;
        return 'string';
      }
      stream.next();
    }
    return 'string';
  },
};

export const iniLanguage = StreamLanguage.define(iniStreamParser);
