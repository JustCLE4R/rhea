// Undo / redo with coalescing, shared by the canvas editors (Text to Image, Photo Collage; D72).
// Pure: it knows nothing about what a state is, so it works for any document type.

export const HISTORY_LIMIT = 100;

export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
  /** The key of the last edit, so a run of the same kind (typing, a slider drag) is one step. */
  lastKey: string | null;
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], lastKey: null };
}

/**
 * Records a new state. With a `key` equal to the previous edit's key the state replaces the present one
 * (typing "YOLO" is one step, not four). Any new edit drops the redo branch. The past is bounded.
 */
export function commit<T>(history: History<T>, next: T, key: string | null = null, limit: number = HISTORY_LIMIT): History<T> {
  if (Object.is(next, history.present)) return history;
  if (key !== null && key === history.lastKey) return { ...history, present: next, future: [] };
  const bound = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : HISTORY_LIMIT));
  const past = [...history.past, history.present];
  while (past.length > bound) past.shift();
  return { past, present: next, future: [], lastKey: key };
}

/** The next edit starts a new step even if it has the same key (call after focus leaves a field or a drag ends). */
export function breakCoalescing<T>(history: History<T>): History<T> {
  return history.lastKey === null ? history : { ...history, lastKey: null };
}

export function canUndo<T>(history: History<T>): boolean {
  return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
  return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], lastKey: null };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...rest] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future: rest, lastKey: null };
}
