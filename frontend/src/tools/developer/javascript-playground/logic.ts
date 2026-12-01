/** Pure helpers for the JavaScript Playground (execution happens in the sandbox runner, never here). */

export type RunStatus = 'idle' | 'running' | 'finished' | 'timeout' | 'stopped';

export const MAX_CODE_LENGTH = 1_000_000;

export const TIMEOUT_OPTIONS = [
  { value: '1000', label: '1 s' },
  { value: '3000', label: '3 s' },
  { value: '5000', label: '5 s' },
  { value: '10000', label: '10 s' },
  { value: '30000', label: '30 s' },
] as const;

export const DEFAULT_TIMEOUT = '5000';

export function parseTimeout(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 500 && n <= 60_000 ? n : 5000;
}

/** Returns a user-facing problem with the code before running it, or null. */
export function validateCode(code: string): string | null {
  if (code.trim() === '') return 'Write some code to run.';
  if (code.length > MAX_CODE_LENGTH) return `Code is longer than ${MAX_CODE_LENGTH.toLocaleString('en-US')} characters.`;
  return null;
}

export function statusText(status: RunStatus, durationMs: number | null): string {
  switch (status) {
    case 'idle':
      return 'Ready';
    case 'running':
      return 'Running…';
    case 'finished':
      return durationMs === null ? 'Finished' : `Finished in ${durationMs} ms`;
    case 'timeout':
      return 'Stopped: time limit reached';
    case 'stopped':
      return 'Stopped';
  }
}

export const SAMPLE_JS = `// Runs in an isolated sandbox: no network, no access to this page.
// Top-level await works. Press Ctrl/⌘ + Enter to run.

const users = [
  { name: 'Ada', languages: ['Analytical Engine'], born: 1815 },
  { name: 'Grace', languages: ['COBOL', 'FLOW-MATIC'], born: 1906 },
];

console.log('Users:', users);
console.table(users.map((u) => u.name));

const byName = new Map(users.map((u) => [u.name, u.born]));
console.log(byName);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
console.time('wait');
await sleep(200);
console.timeEnd('wait');

console.warn('Heads up: warnings are highlighted');
console.error(new Error('…and errors too'));
`;
