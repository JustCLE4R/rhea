# Testing Guide

> **Related:** [tools.md](tools.md) · [frontend.md](frontend.md) · [troubleshooting.md](troubleshooting.md). Index: [README.md](README.md).

How to test everything in this repo, with copyable patterns taken from the existing suites. Setup
details (runner, jsdom polyfills) are in `frontend.md` §8; failures in `troubleshooting.md` §14–17.

---

## 1. What must be tested (by change type)

| You changed… | Required tests | Where |
| --- | --- | --- |
| A tool's logic | Unit tests for every exported function: happy path, every option, empty/whitespace, malformed (assert the message), Unicode/emoji, boundaries, large input if relevant | `tools/<category>/<slug>/logic.test.ts` |
| A tool's UI (non-trivial interaction) | Optional interaction test | `tools/<category>/<slug>/index.test.tsx` |
| A tool-kit component | Behaviour + accessibility (roles, labels, disabled states); export and unit-test pure helpers | `components/tool-kit/*.test.tsx` |
| The preferences store | Actions, persistence shape, import/export validation | `store/preferences.test.ts` |
| Registry / categories | Integrity tests already cover new tools; add a test when you add a helper | `registry/index.test.ts` |
| Router, pages, shell wiring | Integration test through the real router | `app/app.test.tsx` |
| `@rhea/shared` schemas | Type-checked by `pnpm typecheck`; add schema tests when parsing rules are non-trivial (once `shared` gets a test script) | `shared/src/*.test.ts` |
| ESLint rule | Verify by planting violations (see §8) | n/a |

**Not required:** snapshot tests (brittle), tests of shadcn primitives, styling assertions.

---

## 2. Running tests

```bash
pnpm test                                                        # all packages
pnpm --filter @rhea/frontend test:watch                        # watch mode
pnpm --filter @rhea/frontend exec vitest run src/tools/<category>/<slug>  # one folder
pnpm --filter @rhea/frontend exec vitest run -t "name"         # by test name
```
Test files: `frontend/src/**/*.test.{ts,tsx}`. Environment: jsdom. Globals are **off**, so import
`describe/it/expect/vi` from `vitest`.

---

## 3. Logic tests (pure functions)

```ts
import { describe, expect, it } from 'vitest';
import { convertBase64 } from './logic';

describe('convertBase64', () => {
  it('returns empty output for empty input', () => {
    expect(convertBase64('', 'encode')).toEqual({ output: '', error: null });
  });

  it.each([
    ['SGVsbG8@', /Invalid character '@'/],
    ['Zg===', /Too much padding/],
  ])('rejects malformed input %s', (input, message) => {
    const result = convertBase64(input, 'decode');
    expect(result.output).toBe('');
    expect(result.error).toMatch(message);
  });
});
```
- Use `it.each` tables for many input/expected pairs, asserting **messages and locations**, not
  just "has an error".
- Round-trip tests (`decode(encode(x)) === x`) over a list of tricky strings catch encoding bugs.
- Assert security-relevant behaviour explicitly (e.g. `__proto__` stays an own key, no prototype pollution).

### Non-determinism: inject it
Randomness and time must be injectable (`RandomSource` in `password-generator/logic.ts`):
```ts
function sequenceSource(values: number[]): RandomSource {
  let i = 0;
  return (buffer) => { for (let j = 0; j < buffer.length; j++) buffer[j] = values[i++ % values.length] ?? 0; };
}
expect(randomInt(3, sequenceSource([0xffffffff, 7]))).toBe(1); // rejection sampling skipped the biased value
```
For statistical properties with real `crypto`, use generous bounds (e.g. ±10% over 60k draws) so the test isn't flaky.
For time, accept `now: Date = new Date()` as a parameter, or use `vi.useFakeTimers()` + `vi.setSystemTime(...)`.

---

## 4. Component tests (Testing Library)

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

it('clears input', async () => {
  const user = userEvent.setup();
  function Harness() {                     // wrap controlled components in a stateful harness
    const [value, setValue] = useState('abc');
    return <CodeTextarea label="Input" value={value} onChange={setValue} />;
  }
  render(<Harness />);
  await user.click(screen.getByRole('button', { name: /clear/i }));
  expect(screen.getByLabelText('Input')).toHaveValue('');
});
```
Rules:
- Query like a user: `getByRole(role, { name })` → `getByLabelText` → `getByText`. Avoid test ids
  and CSS selectors (the exception is hidden file inputs, §5).
- Use `userEvent.setup()` (not `fireEvent`) for interactions; `await` every action.
- Async UI (lazy tools, router): `await screen.findBy…` or `waitFor`.
- `sonner` toasts: mock when you assert on them: `vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))`.
- Error boundaries: silence expected console noise with `vi.spyOn(console, 'error').mockImplementation(() => undefined)`
  (`restoreMocks: true` resets it after each test).

---

## 5. Recipes for tricky browser APIs

| API | How to test |
| --- | --- |
| Clipboard | `const user = userEvent.setup();` **then** `vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)` |
| File input / `FileDropzone` | `const input = container.querySelector('input[type="file"]') as HTMLInputElement; await user.upload(input, new File(['x'], 'a.png', { type: 'image/png' }))` (verified pattern). Use `matchesAccept` for accept-logic unit tests |
| Drag & drop | Prefer testing `processFiles` behaviour via `user.upload`; drag events in jsdom are limited |
| Downloads (`downloadText`) | `vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')` and spy on `HTMLAnchorElement.prototype.click` |
| Timers (`CopyButton` 1.5 s reset) | `vi.useFakeTimers({ shouldAdvanceTime: true })`, `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`, then `act(() => { vi.advanceTimersByTime(1500); })`; call `vi.useRealTimers()` in `afterEach` (verified pattern) |
| `matchMedia` / theme | Polyfilled to `matches: false`; override per test with `vi.spyOn(window, 'matchMedia')` |
| `crypto.getRandomValues` | Available in Node/jsdom; inject a `RandomSource` for determinism |
| `localStorage` | Real jsdom storage, cleared after each test by `setup.ts` |
| Web Workers | Not available in jsdom: test the worker's pure `logic.ts`, not the worker wiring |

---

## 6. Store tests

```ts
beforeEach(() => usePreferences.setState(defaultPreferences));   // in-memory store isn't reset automatically
it('caps recents', () => {
  for (let i = 0; i < 10; i++) usePreferences.getState().recordToolVisit(`t${i}`);
  expect(usePreferences.getState().recentTools).toHaveLength(MAX_RECENT_TOOLS);
});
```
Assert the persisted shape via `JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)!)` when
you change `partialize` or add fields.

---

## 7. Integration tests (real router, lazy tools)

```tsx
function renderApp(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<Providers><RouterProvider router={router} /></Providers>);
}

it('lazy-loads a tool and records it as recent', async () => {
  renderApp('/tools/json-formatter');
  expect(await screen.findByRole('heading', { level: 1, name: 'JSON Formatter & Validator' })).toBeInTheDocument();
  expect(usePreferences.getState().recentTools[0]).toBe('json-formatter');
});
```
Use integration tests for routing, 404s, dashboard filtering, favorites from the header, and
end-to-end "type input → see output" smoke tests. Keep them few; logic belongs in unit tests.
Scope queries with `within(screen.getByRole('region', { name: 'Tools' }))` when text appears in
several places (sidebar + grid).

---

## 8. Verifying lint boundaries (manual, until a RuleTester suite exists)

```bash
mkdir -p frontend/src/tools/developer/zz-violator
printf "import { formatJson } from '../json-formatter/logic';\nexport const x = formatJson;\n" > frontend/src/tools/developer/zz-violator/index.tsx
pnpm exec eslint frontend/src/tools/developer/zz-violator     # expect: Tool 'zz-violator' must not import from tool 'json-formatter'
rm -rf frontend/src/tools/developer/zz-violator               # ALWAYS clean up
```
A proper `RuleTester` suite for `eslint-rules/tool-boundaries.js` would be a welcome improvement
(it needs a root-level Vitest config or a `node --test` script).

---

## 9. Quality bar

- Tests are deterministic: no real network, no dependence on wall-clock time or test order.
- Each test asserts one behaviour; the name states it ("rejects malformed input …").
- A bug fix comes with a test that fails without the fix.
- Current baseline (2026-12-17): **frontend 1,007 tests** in 100 files, **backend 289 passed + 3 skipped** in 17 files (the skips are the live Media Downloader smoke test, `describe.skipIf(!enabled)`). Phase 1 started at 110. The count should only go up; record big changes in `AGENTS.md` §1.
