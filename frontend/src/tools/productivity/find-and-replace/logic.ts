/**
 * Pure plain-text and regex find-and-replace engine (DOM-free, Worker-safe).
 */

export const RUN_TIMEOUT_MS = 1500;

export interface FindReplaceOptions {
  useRegex: boolean;
  caseSensitive: boolean;
  multiline: boolean;
  replaceAll: boolean;
}

export const DEFAULT_FIND_REPLACE_OPTIONS: FindReplaceOptions = {
  useRegex: false,
  caseSensitive: true,
  multiline: true,
  replaceAll: true,
};

export interface FindReplaceRequest {
  text: string;
  find: string;
  replaceWith: string;
  options: FindReplaceOptions;
}

export interface FindReplaceResult {
  output: string;
  matchCount: number;
  error: string | null;
}

export const SAMPLE_FIND_REPLACE = {
  text: `2026-03-01 ERROR [auth] Failed login for user=alice
2026-03-01 INFO  [api]  GET /v1/items 200
2026-03-02 ERROR [db]   Connection timeout for user=bob`,
  find: '(\\d{4}-\\d{2}-\\d{2})\\s+ERROR\\s+\\[(\\w+)\\]',
  replaceWith: '[$2 ALERT on $1]',
};

export function escapeRegExpLiteral(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function runFindAndReplace(req: FindReplaceRequest): FindReplaceResult {
  const { text, find, replaceWith, options } = req;

  if (text.length === 0) {
    return { output: '', matchCount: 0, error: null };
  }
  if (find.length === 0) {
    return { output: text, matchCount: 0, error: null };
  }

  let flags = 'u';
  if (options.replaceAll) flags += 'g';
  if (!options.caseSensitive) flags += 'i';
  if (options.useRegex && options.multiline) flags += 'm';

  const patternSource = options.useRegex ? find : escapeRegExpLiteral(find);

  let regex: RegExp;
  try {
    regex = new RegExp(patternSource, flags);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      output: '',
      matchCount: 0,
      error: `Invalid regular expression: ${msg}`,
    };
  }

  // Count matches safely (handling zero-length matches without infinite loops)
  let matchCount = 0;
  if (options.replaceAll) {
    const countRegex = new RegExp(patternSource, flags);
    let m: RegExpExecArray | null;
    while ((m = countRegex.exec(text)) !== null) {
      matchCount += 1;
      if (m[0].length === 0) {
        countRegex.lastIndex += 1;
        if (countRegex.lastIndex > text.length) break;
      }
      if (matchCount > 500_000) break;
    }
  } else {
    matchCount = regex.test(text) ? 1 : 0;
  }

  // In plain-text mode, treat `$` in replacement literally rather than capture syntax
  const output = options.useRegex
    ? text.replace(new RegExp(patternSource, flags), replaceWith)
    : text.replace(new RegExp(patternSource, flags), () => replaceWith);

  return {
    output,
    matchCount,
    error: null,
  };
}
