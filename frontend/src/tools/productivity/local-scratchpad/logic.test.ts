import { describe, expect, it } from 'vitest';
import {
  MAX_SCRATCHPAD_BYTES,
  SCRATCHPAD_STORAGE_KEY,
  buildExportFileName,
  countNoteWords,
  createDefaultScratchpadState,
  loadScratchpadState,
  saveScratchpadState,
} from './logic';

describe('local-scratchpad logic', () => {
  it('round-trips valid state through localStorage and falls back safely on corrupt JSON/schema', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const fixedNow = new Date('2026-03-15T08:00:00.000Z');
    const initial = createDefaultScratchpadState(fixedNow);
    const saved = saveScratchpadState(initial, mockStorage);
    expect(saved.saved).toBe(true);
    expect(saved.error).toBeNull();

    const loaded = loadScratchpadState(mockStorage, fixedNow);
    expect(loaded).toEqual(initial);

    // Plant corrupted JSON -> graceful fallback
    store.set(SCRATCHPAD_STORAGE_KEY, '{not-json');
    expect(loadScratchpadState(mockStorage, fixedNow)).toEqual(initial);

    // Plant wrong schema shape -> graceful fallback
    store.set(SCRATCHPAD_STORAGE_KEY, JSON.stringify({ version: 1, tabs: [] }));
    expect(loadScratchpadState(mockStorage, fixedNow)).toEqual(initial);
  });

  it('enforces the 500 KB storage cap and formats word counts & export filenames', () => {
    const huge = createDefaultScratchpadState();
    const firstTab = huge.tabs[0];
    if (!firstTab) throw new Error('Expected initial tab');
    huge.tabs[0] = {
      ...firstTab,
      content: 'x'.repeat(MAX_SCRATCHPAD_BYTES + 1024),
    };
    const res = saveScratchpadState(huge, {
      setItem: () => undefined,
    });
    expect(res.saved).toBe(false);
    expect(res.error).toMatch(/500 KB/i);

    expect(countNoteWords('Hello world! Testing 123.')).toBe(4);
    expect(buildExportFileName('Sprint Retro #4', 'markdown')).toBe('sprint-retro-4.md');
    expect(buildExportFileName('Shopping List', 'plain')).toBe('shopping-list.txt');
  });
});
