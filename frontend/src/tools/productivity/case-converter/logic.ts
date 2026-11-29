/**
 * Pure multi-line case converter with smart acronym & Unicode word splitting.
 */

export type CaseVariantId =
  | 'camel'
  | 'pascal'
  | 'snake'
  | 'kebab'
  | 'constant'
  | 'title'
  | 'sentence'
  | 'upper'
  | 'lower';

export interface CaseConversionItem {
  id: CaseVariantId;
  label: string;
  example: string;
  value: string;
}

export const SAMPLE_CASE_INPUT = 'parseHTMLResponseFromAPI\nuser_profile_settings';

const MINOR_TITLE_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'per', 'the',
  'to', 'up', 'via', 'vs',
]);

/**
 * Splits a single line into word tokens across separators, camelCase transitions,
 * and acronym boundaries (`parseHTMLResponse` -> `['parse', 'HTML', 'Response']`).
 */
export function tokenizeWords(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  const withBoundaries = trimmed
    // Split acronym followed by Capitalized word: "HTMLResponse" -> "HTML Response"
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    // Split lowercase/number followed by Uppercase: "parseHTML" or "v2Api" -> "parse HTML", "v2 Api"
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2');

  return withBoundaries.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function capitalizeWord(word: string): string {
  const chars = Array.from(word);
  const first = chars[0];
  if (!first) return '';
  return first.toLocaleUpperCase() + chars.slice(1).join('').toLocaleLowerCase();
}

function convertSingleLine(line: string, variant: CaseVariantId): string {
  if (variant === 'upper') return line.toLocaleUpperCase();
  if (variant === 'lower') return line.toLocaleLowerCase();

  if (variant === 'sentence') {
    const trimmed = line.trim();
    if (!trimmed) return '';
    const lowered = trimmed.toLocaleLowerCase();
    return lowered.replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, (match) => match.toLocaleUpperCase());
  }

  const words = tokenizeWords(line);
  if (words.length === 0) return '';

  switch (variant) {
    case 'camel':
      return words
        .map((w, idx) => (idx === 0 ? w.toLocaleLowerCase() : capitalizeWord(w)))
        .join('');
    case 'pascal':
      return words.map(capitalizeWord).join('');
    case 'snake':
      return words.map((w) => w.toLocaleLowerCase()).join('_');
    case 'kebab':
      return words.map((w) => w.toLocaleLowerCase()).join('-');
    case 'constant':
      return words.map((w) => w.toLocaleUpperCase()).join('_');
    case 'title':
      return words
        .map((w, idx) => {
          const low = w.toLocaleLowerCase();
          if (idx > 0 && idx < words.length - 1 && MINOR_TITLE_WORDS.has(low)) {
            return low;
          }
          // Preserve all-uppercase short acronyms like API / HTTP / ID
          if (w.length >= 2 && w.length <= 5 && w === w.toLocaleUpperCase() && /\p{Lu}/u.test(w)) {
            return w;
          }
          return capitalizeWord(w);
        })
        .join(' ');
  }
}

export function convertCase(input: string, variant: CaseVariantId): string {
  if (input.length === 0) return '';
  return input
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => convertSingleLine(line, variant))
    .join('\n');
}

const VARIANT_META: readonly { id: CaseVariantId; label: string; example: string }[] = [
  { id: 'camel', label: 'camelCase', example: 'myVariableName' },
  { id: 'pascal', label: 'PascalCase', example: 'MyVariableName' },
  { id: 'snake', label: 'snake_case', example: 'my_variable_name' },
  { id: 'kebab', label: 'kebab-case', example: 'my-variable-name' },
  { id: 'constant', label: 'CONSTANT_CASE', example: 'MY_VARIABLE_NAME' },
  { id: 'title', label: 'Title Case', example: 'My Variable Name' },
  { id: 'sentence', label: 'Sentence case', example: 'My variable name' },
  { id: 'upper', label: 'UPPERCASE', example: 'MY VARIABLE NAME' },
  { id: 'lower', label: 'lowercase', example: 'my variable name' },
];

export function convertAllCases(input: string): CaseConversionItem[] {
  return VARIANT_META.map((meta) => ({
    ...meta,
    value: convertCase(input, meta.id),
  }));
}
