import { StreamLanguage, type StreamParser } from '@codemirror/language';

/** Minimal Prisma schema tokenizer (blocks, field types, attributes, comments, strings). */

const BLOCK_KEYWORDS = new Set(['model', 'enum', 'datasource', 'generator', 'type', 'view']);
const SCALARS = new Set(['String', 'Int', 'BigInt', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'Bytes', 'Unsupported']);

export interface PrismaState {
  /** Inside a block body (`{ … }`): the first word on a line is a field name. */
  depth: number;
}

export const prismaStreamParser: StreamParser<PrismaState> = {
  name: 'prisma',
  startState: () => ({ depth: 0 }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.match('///')) {
      stream.skipToEnd();
      return 'docComment';
    }
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    const ch = stream.peek();
    if (ch === '"') {
      stream.next();
      while (!stream.eol()) {
        const next = stream.next();
        if (next === '\\') stream.next();
        else if (next === '"') break;
      }
      return 'string';
    }
    if (ch === '{') {
      stream.next();
      state.depth += 1;
      return 'brace';
    }
    if (ch === '}') {
      stream.next();
      state.depth = Math.max(0, state.depth - 1);
      return 'brace';
    }
    if (ch === '@' && stream.match(/^@@?[A-Za-z_][\w.]*/)) return 'meta';
    if (stream.match(/^-?\d+(\.\d+)?/)) return 'number';
    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.current();
      if (state.depth === 0 && BLOCK_KEYWORDS.has(word)) return 'keyword';
      if (word === 'true' || word === 'false') return 'atom';
      if (SCALARS.has(word)) return 'typeName';
      // First identifier on a line inside a block is the field/key name.
      const before = stream.string.slice(0, stream.start).trim();
      if (state.depth > 0 && before === '') return 'propertyName';
      if (/^[A-Z]/.test(word)) return 'typeName';
      return 'variableName';
    }
    if (stream.match(/^[?[\]=]+/)) return 'operator';
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '//' } },
};

export const prismaLanguage = StreamLanguage.define(prismaStreamParser);
