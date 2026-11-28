export const SUPPORTED_FLAGS = ['g', 'i', 'm', 's', 'u'] as const;
export type RegexFlag = (typeof SUPPORTED_FLAGS)[number];

export const FLAG_LABELS: Record<RegexFlag, string> = {
  g: 'global',
  i: 'ignore case',
  m: 'multiline',
  s: 'dotAll',
  u: 'unicode',
};

export const MAX_MATCHES = 1000;
export const RUN_TIMEOUT_MS = 1500;

export interface RegexRequest {
  pattern: string;
  flags: string;
  text: string;
  /** Replacement template (`$1`, `$<name>`, `$&`…). `null` skips the replace preview. */
  replacement: string | null;
}

export interface RegexMatch {
  index: number;
  end: number;
  text: string;
  /** Numbered groups ($1, $2…); `undefined` when a group did not participate. */
  groups: (string | undefined)[];
  named: Record<string, string | undefined> | null;
}

export interface RegexResult {
  matches: RegexMatch[];
  truncated: boolean;
  replaced: string | null;
  error: string | null;
}

export interface Segment {
  text: string;
  /** Index into `matches` when this segment is a match. */
  match: number | null;
}

export const SAMPLE = {
  pattern: '(?<user>[\\w.+-]+)@(?<domain>[\\w-]+(?:\\.[\\w-]+)+)',
  flags: 'g',
  text: 'Contact ada@example.com or linus.t@kernel.org.\nInvalid: nobody@, @nowhere.com',
  replacement: '$<user> [at] $<domain>',
};

const EMPTY_RESULT: RegexResult = { matches: [], truncated: false, replaced: null, error: null };

/** Normalises a flag string: only supported flags, no duplicates, canonical order. */
export function normalizeFlags(flags: string): string {
  return SUPPORTED_FLAGS.filter((flag) => flags.includes(flag)).join('');
}

export function buildRegex(pattern: string, flags: string): { regex: RegExp | null; error: string | null } {
  try {
    return { regex: new RegExp(pattern, normalizeFlags(flags)), error: null };
  } catch (error) {
    return { regex: null, error: error instanceof Error ? error.message : String(error) };
  }
}

function toMatch(match: RegExpExecArray): RegexMatch {
  return {
    index: match.index,
    end: match.index + match[0].length,
    text: match[0],
    groups: match.slice(1),
    named: match.groups ? { ...match.groups } : null,
  };
}

/** Executes the regex synchronously. Intended to run inside the Web Worker. Never throws. */
export function runRegex(request: RegexRequest, maxMatches = MAX_MATCHES): RegexResult {
  if (request.pattern === '') return EMPTY_RESULT;
  const { regex, error } = buildRegex(request.pattern, request.flags);
  if (!regex) return { ...EMPTY_RESULT, error };

  const matches: RegexMatch[] = [];
  let truncated = false;
  if (regex.global) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(request.text)) !== null) {
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      matches.push(toMatch(match));
      if (match[0] === '') {
        // Avoid infinite loops on empty matches; step over a whole code point in unicode mode.
        const code = request.text.codePointAt(regex.lastIndex) ?? 0;
        regex.lastIndex += regex.unicode && code > 0xffff ? 2 : 1;
      }
    }
  } else {
    const match = regex.exec(request.text);
    if (match) matches.push(toMatch(match));
  }

  let replaced: string | null = null;
  if (request.replacement !== null) {
    const fresh = new RegExp(regex.source, regex.flags);
    replaced = request.text.replace(fresh, request.replacement);
  }
  return { matches, truncated, replaced, error: null };
}

/** Splits text into plain and matched segments for highlighting (empty matches are skipped). */
export function toSegments(text: string, matches: readonly RegexMatch[]): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    if (match.end === match.index || match.index < cursor) return;
    if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index), match: null });
    segments.push({ text: text.slice(match.index, match.end), match: index });
    cursor = match.end;
  });
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: null });
  return segments;
}
