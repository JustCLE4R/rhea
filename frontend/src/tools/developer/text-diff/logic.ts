import { createTwoFilesPatch, diffLines } from 'diff';

export interface DiffOptions {
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
}

export type LineType = 'equal' | 'added' | 'removed';

export interface DiffLine {
  type: LineType;
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
}

export interface SideCell {
  type: LineType | 'empty';
  number: number | null;
  text: string;
}

export interface SideBySideRow {
  left: SideCell;
  right: SideCell;
}

export interface DiffResult {
  lines: DiffLine[];
  rows: SideBySideRow[];
  stats: { added: number; removed: number; unchanged: number };
  identical: boolean;
}

export const DEFAULT_DIFF_OPTIONS: DiffOptions = { ignoreWhitespace: false, ignoreCase: false };

export const SAMPLE_ORIGINAL = `function greet(name) {
  console.log("Hello, " + name);
  return true;
}

greet("world");
`;

export const SAMPLE_MODIFIED = `function greet(name, punctuation = "!") {
  console.log(\`Hello, \${name}\${punctuation}\`);
  return true;
}

greet("world");
greet("tools");
`;

/** Normalises line endings to LF. */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Splits text into lines; a trailing newline does not create an extra empty line. */
export function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = normalizeNewlines(text).split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function withTrailingNewline(text: string): string {
  const normalized = normalizeNewlines(text);
  return normalized === '' || normalized.endsWith('\n') ? normalized : `${normalized}\n`;
}

/** The form of a line used for comparison only (display always uses the original text). */
export function comparisonKey(line: string, options: DiffOptions): string {
  let key = options.ignoreWhitespace ? line.replace(/\s+/g, '') : line; // like `git diff -w`
  if (options.ignoreCase) key = key.toLowerCase();
  return key;
}

function toComparable(lines: string[], options: DiffOptions): string {
  return lines.map((line) => `${comparisonKey(line, options)}\n`).join('');
}

/** Line diff. Differences in the final newline and CRLF vs LF are ignored. */
export function computeDiff(original: string, modified: string, options: DiffOptions = DEFAULT_DIFF_OPTIONS): DiffResult {
  const oldLines = splitLines(original);
  const newLines = splitLines(modified);
  // Diff normalised copies line-for-line, then map results back to the original lines by count.
  const changes = diffLines(toComparable(oldLines, options), toComparable(newLines, options));

  const lines: DiffLine[] = [];
  const rows: SideBySideRow[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  let pendingRemoved: SideCell[] = [];
  let pendingAdded: SideCell[] = [];

  const flushPairs = () => {
    const length = Math.max(pendingRemoved.length, pendingAdded.length);
    for (let i = 0; i < length; i += 1) {
      rows.push({
        left: pendingRemoved[i] ?? { type: 'empty', number: null, text: '' },
        right: pendingAdded[i] ?? { type: 'empty', number: null, text: '' },
      });
    }
    pendingRemoved = [];
    pendingAdded = [];
  };

  for (const change of changes) {
    const count = change.count;
    if (change.removed) {
      for (let i = 0; i < count; i += 1) {
        const text = oldLines[oldIndex] ?? '';
        oldIndex += 1;
        lines.push({ type: 'removed', text, oldNumber: oldIndex, newNumber: null });
        pendingRemoved.push({ type: 'removed', number: oldIndex, text });
      }
    } else if (change.added) {
      for (let i = 0; i < count; i += 1) {
        const text = newLines[newIndex] ?? '';
        newIndex += 1;
        lines.push({ type: 'added', text, oldNumber: null, newNumber: newIndex });
        pendingAdded.push({ type: 'added', number: newIndex, text });
      }
    } else {
      flushPairs();
      for (let i = 0; i < count; i += 1) {
        // Take text from each side's own lines: with ignore options the library reports only the new text.
        const leftText = oldLines[oldIndex] ?? '';
        const rightText = newLines[newIndex] ?? '';
        oldIndex += 1;
        newIndex += 1;
        lines.push({ type: 'equal', text: rightText, oldNumber: oldIndex, newNumber: newIndex });
        rows.push({
          left: { type: 'equal', number: oldIndex, text: leftText },
          right: { type: 'equal', number: newIndex, text: rightText },
        });
      }
    }
  }
  flushPairs();

  const stats = {
    added: lines.filter((line) => line.type === 'added').length,
    removed: lines.filter((line) => line.type === 'removed').length,
    unchanged: lines.filter((line) => line.type === 'equal').length,
  };
  return { lines, rows, stats, identical: stats.added === 0 && stats.removed === 0 };
}

/** Exact unified patch (ignore options do not apply, so the patch stays applicable). */
export function createPatch(original: string, modified: string, context = 3): string {
  return createTwoFilesPatch('original', 'modified', withTrailingNewline(original), withTrailingNewline(modified), undefined, undefined, {
    context,
  });
}
