import { describe, expect, it } from 'vitest';
import { SAMPLE_MODIFIED, SAMPLE_ORIGINAL, computeDiff, createPatch, splitLines } from './logic';

describe('computeDiff', () => {
  it('reports identical texts', () => {
    const result = computeDiff('a\nb\n', 'a\nb\n');
    expect(result.identical).toBe(true);
    expect(result.stats).toEqual({ added: 0, removed: 0, unchanged: 2 });
  });

  it('numbers added, removed and unchanged lines', () => {
    const { lines, stats } = computeDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(stats).toEqual({ added: 2, removed: 1, unchanged: 2 });
    expect(lines).toEqual([
      { type: 'equal', text: 'a', oldNumber: 1, newNumber: 1 },
      { type: 'removed', text: 'b', oldNumber: 2, newNumber: null },
      { type: 'added', text: 'B', oldNumber: null, newNumber: 2 },
      { type: 'equal', text: 'c', oldNumber: 3, newNumber: 3 },
      { type: 'added', text: 'd', oldNumber: null, newNumber: 4 },
    ]);
  });

  it('pairs removed and added lines side by side, padding the shorter side', () => {
    const { rows } = computeDiff('x\nold1\nold2\ny', 'x\nnew1\ny');
    expect(rows[1]).toEqual({
      left: { type: 'removed', number: 2, text: 'old1' },
      right: { type: 'added', number: 2, text: 'new1' },
    });
    expect(rows[2]).toEqual({
      left: { type: 'removed', number: 3, text: 'old2' },
      right: { type: 'empty', number: null, text: '' },
    });
    expect(rows[3]?.left.text).toBe('y');
  });

  it('ignores whitespace and case when asked, showing each side its own text', () => {
    expect(computeDiff('Hello  World', 'hello world').identical).toBe(false);
    const result = computeDiff('Hello  World\n', 'hello world\n', { ignoreWhitespace: true, ignoreCase: true });
    expect(result.identical).toBe(true);
    expect(result.rows[0]?.left.text).toBe('Hello  World');
    expect(result.rows[0]?.right.text).toBe('hello world');
  });

  it('ignores all whitespace differences like git diff -w', () => {
    expect(computeDiff('a b\n\tc', 'ab\nc  ', { ignoreWhitespace: true, ignoreCase: false }).identical).toBe(true);
    expect(computeDiff('A', 'a', { ignoreWhitespace: true, ignoreCase: false }).identical).toBe(false);
  });

  it('ignores CRLF vs LF and a missing final newline', () => {
    expect(computeDiff('a\r\nb\r\n', 'a\nb').identical).toBe(true);
  });

  it('handles empty inputs', () => {
    expect(computeDiff('', '').identical).toBe(true);
    expect(computeDiff('', 'a\nb').stats).toEqual({ added: 2, removed: 0, unchanged: 0 });
    expect(computeDiff('a', '').stats).toEqual({ added: 0, removed: 1, unchanged: 0 });
  });

  it('diffs the bundled samples', () => {
    const { stats } = computeDiff(SAMPLE_ORIGINAL, SAMPLE_MODIFIED);
    expect(stats).toEqual({ added: 3, removed: 2, unchanged: 4 });
  });
});

describe('createPatch', () => {
  it('produces a unified patch with headers and hunks', () => {
    const patch = createPatch('a\nb\nc\n', 'a\nB\nc\n');
    expect(patch).toContain('--- original');
    expect(patch).toContain('+++ modified');
    expect(patch).toContain('@@ -1,3 +1,3 @@');
    expect(patch).toContain('-b\n+B');
  });
});

describe('splitLines', () => {
  it('does not add a phantom line for a trailing newline', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\r\nb')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
    expect(splitLines('\n')).toEqual(['']);
  });
});
