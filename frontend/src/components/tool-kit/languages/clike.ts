import { StreamLanguage, type StreamParser } from '@codemirror/language';

/**
 * Small C-family stream tokenizer shared by Java and C# (zero extra dependencies).
 * Handles line/block comments, strings (incl. Java text blocks and C# verbatim strings),
 * chars, numbers, annotations/attributes, keywords, literals and PascalCase type names.
 */

interface CLikeConfig {
  name: string;
  keywords: ReadonlySet<string>;
  atoms: ReadonlySet<string>;
  /** Java `@Annotation` (C# uses `[Attribute]`, tokenized as normal identifiers). */
  annotations: boolean;
  /** Java `"""` text blocks. */
  textBlocks: boolean;
  /** C# `@"verbatim"` and `$"interpolated"` strings. */
  verbatimStrings: boolean;
}

export interface CLikeState {
  inBlockComment: boolean;
  /** Open multi-line string delimiter: `"""` (Java text block) or `@"` (C# verbatim). */
  inString: '"""' | '@"' | null;
}

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(/\s+/).filter(Boolean));
}

function makeParser(config: CLikeConfig): StreamParser<CLikeState> {
  return {
    name: config.name,
    startState: () => ({ inBlockComment: false, inString: null }),
    token(stream, state) {
      if (state.inBlockComment) {
        while (!stream.eol()) {
          if (stream.match('*/')) {
            state.inBlockComment = false;
            break;
          }
          stream.next();
        }
        return 'comment';
      }
      if (state.inString !== null) {
        const delimiter = state.inString;
        while (!stream.eol()) {
          if (delimiter === '"""' && stream.match('"""')) {
            state.inString = null;
            break;
          }
          if (delimiter === '@"') {
            if (stream.match('""')) continue; // escaped quote inside verbatim string
            if (stream.eat('"')) {
              state.inString = null;
              break;
            }
          }
          const ch = stream.next();
          if (ch === '\\' && delimiter === '"""') stream.next();
        }
        return 'string';
      }

      if (stream.eatSpace()) return null;

      if (stream.match('//')) {
        stream.skipToEnd();
        return 'comment';
      }
      if (stream.match('/*')) {
        state.inBlockComment = true;
        while (!stream.eol()) {
          if (stream.match('*/')) {
            state.inBlockComment = false;
            break;
          }
          stream.next();
        }
        return 'comment';
      }

      if (config.textBlocks && stream.match('"""')) {
        state.inString = '"""';
        return 'string';
      }
      if (config.verbatimStrings && (stream.match('@"') || stream.match('$@"') || stream.match('@$"'))) {
        state.inString = '@"';
        while (!stream.eol()) {
          if (stream.match('""')) continue;
          if (stream.eat('"')) {
            state.inString = null;
            break;
          }
          stream.next();
        }
        return 'string';
      }
      if (config.verbatimStrings && stream.match('$"')) {
        while (!stream.eol()) {
          const ch = stream.next();
          if (ch === '\\') stream.next();
          else if (ch === '"') break;
        }
        return 'string';
      }

      const ch = stream.peek();
      if (ch === '"' || ch === "'") {
        stream.next();
        while (!stream.eol()) {
          const next = stream.next();
          if (next === '\\') stream.next();
          else if (next === ch) break;
        }
        return 'string';
      }

      if (config.annotations && ch === '@' && stream.match(/^@[A-Za-z_][\w.]*/)) return 'meta';
      if (!config.annotations && ch === '#' && stream.sol() && stream.match(/^#\w+/)) {
        stream.skipToEnd();
        return 'meta'; // C# preprocessor directives
      }

      if (stream.match(/^0[xX][0-9a-fA-F_]+[lLuU]*/) || stream.match(/^0[bB][01_]+[lLuU]*/) || stream.match(/^\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?[fFdDmMlLuU]*/)) {
        return 'number';
      }

      if (stream.match(/^[A-Za-z_]\w*/)) {
        const word = stream.current();
        if (config.keywords.has(word)) return 'keyword';
        if (config.atoms.has(word)) return 'atom';
        if (/^[A-Z]/.test(word)) return 'typeName';
        return 'variableName';
      }

      if (stream.match(/^[+\-*/%=<>!&|^~?:]+/)) return 'operator';
      stream.next();
      return null;
    },
    languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } } },
  };
}

export const javaStreamParser = makeParser({
  name: 'java',
  keywords: words(
    'abstract assert boolean break byte case catch char class const continue default do double else enum exports extends final finally float for goto if implements import instanceof int interface long module native new non-sealed open opens package permits private protected provides public record requires return sealed short static strictfp super switch synchronized this throw throws to transient transitive try uses var void volatile while with yield',
  ),
  atoms: words('true false null'),
  annotations: true,
  textBlocks: true,
  verbatimStrings: false,
});

export const csharpStreamParser = makeParser({
  name: 'csharp',
  keywords: words(
    'abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double dynamic else enum event explicit extern finally fixed float for foreach get goto if implicit in init int interface internal is lock long namespace new nint nuint object operator out override params partial private protected public readonly record ref required return sbyte sealed set short sizeof stackalloc static string struct switch this throw try typeof uint ulong unchecked unsafe ushort using value var virtual void volatile when where while with yield',
  ),
  atoms: words('true false null'),
  annotations: false,
  textBlocks: false,
  verbatimStrings: true,
});

export const javaLanguage = StreamLanguage.define(javaStreamParser);
export const csharpLanguage = StreamLanguage.define(csharpStreamParser);
