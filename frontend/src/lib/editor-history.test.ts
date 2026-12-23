import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, breakCoalescing, canRedo, canUndo, commit, createHistory, redo, undo } from './editor-history';

describe('history', () => {
  it('undo past the start and redo past the end do nothing', () => {
    const h = createHistory(0);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it('commits, undoes and redoes', () => {
    let h = createHistory(0);
    h = commit(h, 1);
    h = commit(h, 2);
    expect(h.present).toBe(2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toBe(0);
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(false);
  });

  it('a new edit after an undo drops the redo branch', () => {
    let h = commit(commit(createHistory(0), 1), 2);
    h = undo(h);
    h = commit(h, 9);
    expect(canRedo(h)).toBe(false);
    expect(h.present).toBe(9);
    expect(undo(h).present).toBe(1);
  });

  it('coalesces edits with the same key, and breakCoalescing starts a new step', () => {
    let h = createHistory('');
    for (const value of ['Y', 'YO', 'YOL', 'YOLO']) h = commit(h, value, 'text:l1');
    expect(h.past).toHaveLength(1);
    expect(undo(h).present).toBe('');
    h = breakCoalescing(h);
    h = commit(h, 'YOLO!', 'text:l1');
    expect(h.past).toHaveLength(2);
    expect(breakCoalescing(createHistory(1))).toEqual(createHistory(1));
    h = commit(h, 'other', 'text:l2');
    expect(h.past).toHaveLength(3);
  });

  it('a coalesced edit after an undo also drops the redo branch', () => {
    let h = commit(createHistory(0), 1, 'k');
    h = undo(h);
    h = commit(h, 5, 'k');
    expect(canRedo(h)).toBe(false);
  });

  it('ignores a commit of the same value and bounds the past', () => {
    const h = createHistory(1);
    expect(commit(h, 1)).toBe(h);
    let long = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 25; i += 1) long = commit(long, i);
    expect(long.past).toHaveLength(HISTORY_LIMIT);
    expect(long.past[0]).toBe(25);
    let tiny = createHistory(0);
    for (let i = 1; i <= 5; i += 1) tiny = commit(tiny, i, null, 2);
    expect(tiny.past).toHaveLength(2);
    expect(commit(createHistory(0), 1, null, 0).past).toHaveLength(1);
    expect(commit(createHistory(0), 1, null, Number.NaN).past).toHaveLength(1);
  });
});
