/**
 * Pure, linear-time text cleaning pipeline.
 * HTML tag stripping uses a pure character state machine — never DOM `innerHTML`.
 */

export interface TextCleanerOptions {
  trimLines: boolean;
  collapseSpaces: boolean;
  removeBlankLines: boolean;
  stripHtmlTags: boolean;
  removeAccents: boolean;
  stripNonAscii: boolean;
}

export const DEFAULT_CLEANER_OPTIONS: TextCleanerOptions = {
  trimLines: true,
  collapseSpaces: true,
  removeBlankLines: true,
  stripHtmlTags: false,
  removeAccents: false,
  stripNonAscii: false,
};

export const SAMPLE_DIRTY_TEXT = `   <h1>  Quarterly   Update — Café   Résumé 🚀  </h1>   

   <p>Here   are   the    key   highlights    from   Q4.</p>   


   <ul>
     <li>  Revenue   grew   by   24%   </li>
   </ul>   `;

export interface TextCleanerResult {
  output: string;
  charsRemoved: number;
  linesRemoved: number;
  error: null;
}

/**
 * Pure O(n) HTML tag scanner that strips `<tag ...>` and `<!-- ... -->` without DOM parsing.
 * Unclosed `<` characters (such as `2 < 5`) are preserved literally.
 */
export function stripHtmlTagsPure(input: string): string {
  let out = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    if (input[i] === '<') {
      if (input.startsWith('<!--', i)) {
        const endComment = input.indexOf('-->', i + 4);
        if (endComment !== -1) {
          i = endComment + 3;
          continue;
        }
      }

      const nextChar = input[i + 1] ?? '';
      if (/^[a-zA-Z/!?]/.test(nextChar)) {
        let j = i + 2;
        let quote: '"' | "'" | null = null;
        while (j < len) {
          const ch = input[j];
          if (quote) {
            if (ch === quote) quote = null;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          } else if (ch === '>') {
            break;
          }
          j++;
        }
        if (j < len && input[j] === '>') {
          i = j + 1;
          continue;
        }
      }
    }
    out += input[i];
    i++;
  }

  return out;
}

export function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/Æ/g, 'AE')
    .replace(/æ/g, 'ae')
    .replace(/Ø/g, 'O')
    .replace(/ø/g, 'o')
    .replace(/Ł/g, 'L')
    .replace(/ł/g, 'l');
}

export function cleanText(
  input: string,
  options: TextCleanerOptions = DEFAULT_CLEANER_OPTIONS,
): TextCleanerResult {
  if (input.length === 0) {
    return { output: '', charsRemoved: 0, linesRemoved: 0, error: null };
  }

  let text = input.replace(/\r\n?/g, '\n');
  const origLines = text.split('\n').length;
  const origChars = Array.from(input).length;

  if (options.stripHtmlTags) {
    text = stripHtmlTagsPure(text);
  }

  if (options.removeAccents) {
    text = stripDiacritics(text);
  }

  if (options.stripNonAscii) {
    text = text.replace(/[^\t\n\r -~]/g, '');
  }

  let lines = text.split('\n');

  if (options.collapseSpaces) {
    lines = lines.map((line) => line.replace(/[ \t\u00A0]+/g, ' '));
  }

  if (options.trimLines) {
    lines = lines.map((line) => line.trim());
  }

  if (options.removeBlankLines) {
    lines = lines.filter((line) => line.trim().length > 0);
  }

  const output = lines.join('\n');
  const outChars = Array.from(output).length;
  const outLines = output.length === 0 ? 0 : lines.length;

  return {
    output,
    charsRemoved: Math.max(0, origChars - outChars),
    linesRemoved: Math.max(0, origLines - outLines),
    error: null,
  };
}
