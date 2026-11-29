/**
 * Pure Zod-validated, size-capped localStorage persistence and tab helpers for Local Scratchpad.
 * Strictly isolated under `tools:scratchpad:v1` — never touches global shell preferences.
 */
import { z } from 'zod';

export const SCRATCHPAD_STORAGE_KEY = 'tools:scratchpad:v1';
export const MAX_SCRATCHPAD_BYTES = 500 * 1024; // 500 KB cap
export const MAX_SCRATCHPAD_TABS = 20;

export const scratchpadModeSchema = z.enum(['markdown', 'plain']);
export type ScratchpadMode = z.infer<typeof scratchpadModeSchema>;

export const scratchpadTabSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(80),
  mode: scratchpadModeSchema,
  content: z.string(),
  updatedAt: z.string(),
});
export type ScratchpadTab = z.infer<typeof scratchpadTabSchema>;

export const scratchpadStateSchema = z.object({
  version: z.literal(1),
  activeTabId: z.string().min(1),
  tabs: z.array(scratchpadTabSchema).min(1).max(MAX_SCRATCHPAD_TABS),
});
export type ScratchpadState = z.infer<typeof scratchpadStateSchema>;

export function createDefaultScratchpadState(now: Date = new Date()): ScratchpadState {
  const id = 'note-1';
  return {
    version: 1,
    activeTabId: id,
    tabs: [
      {
        id,
        title: 'Quick Notes',
        mode: 'markdown',
        content: '# Quick Notes\n\n- Saved locally in this browser only\n- Switch between **Markdown** and **Plain Text** anytime\n',
        updatedAt: now.toISOString(),
      },
    ],
  };
}

export function loadScratchpadState(
  storage: Pick<Storage, 'getItem'> | null,
  now: Date = new Date(),
): ScratchpadState {
  if (!storage) return createDefaultScratchpadState(now);
  try {
    const raw = storage.getItem(SCRATCHPAD_STORAGE_KEY);
    if (!raw) return createDefaultScratchpadState(now);
    const bytes = new TextEncoder().encode(raw).byteLength;
    if (bytes > MAX_SCRATCHPAD_BYTES * 2) {
      return createDefaultScratchpadState(now);
    }
    const parsedJson: unknown = JSON.parse(raw);
    const validated = scratchpadStateSchema.safeParse(parsedJson);
    if (!validated.success) {
      return createDefaultScratchpadState(now);
    }
    const data = validated.data;
    const hasActive = data.tabs.some((t) => t.id === data.activeTabId);
    const fallbackId = data.tabs[0]?.id ?? 'note-1';
    return hasActive ? data : { ...data, activeTabId: fallbackId };
  } catch {
    return createDefaultScratchpadState(now);
  }
}

export function saveScratchpadState(
  state: ScratchpadState,
  storage: Pick<Storage, 'setItem'> | null,
): { saved: boolean; byteSize: number; error: string | null } {
  const serialized = JSON.stringify(state);
  const byteSize = new TextEncoder().encode(serialized).byteLength;

  if (byteSize > MAX_SCRATCHPAD_BYTES) {
    return {
      saved: false,
      byteSize,
      error: 'Scratchpad exceeds the 500 KB local storage limit — export or trim notes so changes can be saved.',
    };
  }

  if (!storage) {
    return { saved: false, byteSize, error: 'Browser localStorage is unavailable.' };
  }

  try {
    storage.setItem(SCRATCHPAD_STORAGE_KEY, serialized);
    return { saved: true, byteSize, error: null };
  } catch {
    return {
      saved: false,
      byteSize,
      error: 'Browser storage quota exceeded — export notes to disk to avoid losing work.',
    };
  }
}

export function countNoteWords(content: string): number {
  if (!content.trim()) return 0;
  return (content.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export function buildExportFileName(title: string, mode: ScratchpadMode): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = slug || 'note';
  return mode === 'markdown' ? `${base}.md` : `${base}.txt`;
}
