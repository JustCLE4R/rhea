import { StreamLanguage, type StreamParser } from '@codemirror/language';

export interface CsvStreamState {
  inQuotedField: boolean;
  lineIndex: number;
  colIndex: number;
}

export const csvStreamParser: StreamParser<CsvStreamState> = {
  name: 'csv',
  startState: () => ({ inQuotedField: false, lineIndex: 0, colIndex: 0 }),
  token(stream, state) {
    if (state.inQuotedField) {
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '"') {
          if (stream.peek() === '"') {
            stream.next();
            continue;
          }
          state.inQuotedField = false;
          return state.lineIndex === 0 ? 'property' : 'string';
        }
      }
      return state.lineIndex === 0 ? 'property' : 'string';
    }

    if (stream.sol()) {
      state.colIndex = 0;
    }

    const peek = stream.peek();
    if (peek === ',' || peek === '\t') {
      stream.next();
      state.colIndex += 1;
      if (stream.eol()) state.lineIndex += 1;
      return 'operator';
    }

    if (peek === '"') {
      stream.next();
      state.inQuotedField = true;
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '"') {
          if (stream.peek() === '"') {
            stream.next();
            continue;
          }
          state.inQuotedField = false;
          break;
        }
      }
      const isHeader = state.lineIndex === 0;
      if (stream.eol() && !state.inQuotedField) state.lineIndex += 1;
      return isHeader ? 'property' : 'string';
    }

    // Unquoted cell up to next comma/tab or end of line.
    let cell = '';
    while (!stream.eol()) {
      const ch = stream.peek();
      if (ch === ',' || ch === '\t') break;
      cell += stream.next() ?? '';
    }

    const isHeader = state.lineIndex === 0;
    if (stream.eol()) state.lineIndex += 1;

    if (isHeader) return 'property';

    const trimmed = cell.trim();
    if (/^(?:true|false)$/i.test(trimmed)) return 'bool';
    if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) return 'number';
    if (trimmed === '' || /^null$/i.test(trimmed)) return 'atom';
    return state.colIndex % 2 === 0 ? 'string' : 'def';
  },
};

export const csvLanguage = StreamLanguage.define(csvStreamParser);
