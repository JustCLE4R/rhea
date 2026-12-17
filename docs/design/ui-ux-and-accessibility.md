# UI/UX Patterns & Accessibility

> **Related:** [frontend.md](frontend.md) · [tools.md](tools.md) · [codebase-reference.md](codebase-reference.md). Index: [README.md](README.md).

How tools should look, behave and read, so 100+ tools feel like one product. Visual tokens and
shell behaviour are in `frontend.md` §3 and §6; component props in `codebase-reference.md` §3.

---

## 1. Tool archetypes: pick one, then copy its skeleton

| Archetype | Examples | Layout | Reference |
| --- | --- | --- | --- |
| **A. Text transform** (input → output) | JSON/XML/SQL formatter, Base64, URL codec, case converter, hash of text | Options bar → `SplitPane` (input `CodeTextarea` / read-only output `CodeTextarea`) | `json-formatter`, `base64-codec` |
| **B. Generator** (options → generated values) | Passwords, UUIDs, random strings, palettes | Two columns on `lg`: options card (left, `20rem`) + results list (right), with Regenerate in the header `actions` | `password-generator` |
| **C. File processor** (file(s) → result/download) | Image resize/convert, EXIF viewer, PDF merge, file hash | `FileDropzone` → file list/preview → options → result + Download | none yet (Phase 3) |
| **D. Calculator / converter** (fields → computed values) | Unit, date, percentage, loan, timestamp | Form grid of labelled inputs → result cards; live compute | none yet (Phase 2) |
| **E. Inspector / viewer** (paste → structured view) | JWT decoder, regex tester, diff, cron explainer | Input on top or left → tabs/sections/tables of findings | none yet (Phase 2) |

### Skeleton A: text transform
```tsx
export default function XTool() {
  const [input, setInput] = useState('');
  const [opts, setOpts] = useState(DEFAULT_OPTIONS);
  const deferred = useDeferredValue(input);
  const result = useMemo(() => transform(deferred, opts), [deferred, opts]);
  return (
    <ToolPageShell meta={toolMeta} onReset={() => { setInput(''); setOpts(DEFAULT_OPTIONS); }}
      actions={<Button variant="outline" size="sm" onClick={() => setInput(SAMPLE)}>Load sample</Button>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3">{/* options */}</div>
        <SplitPane>
          <CodeTextarea label="Input" value={input} onChange={setInput} error={result.error} />
          <CodeTextarea label="Output" value={result.output} downloadFileName="output.txt" />
        </SplitPane>
      </div>
    </ToolPageShell>
  );
}
```

### Skeleton B: generator (regenerate in handlers, never in effects)
```tsx
const [options, setOptions] = useState(DEFAULTS);
const [result, setResult] = useState(() => generate(DEFAULTS));
function update(next: Options) { setOptions(next); setResult(generate(next)); }
// every control calls update({ ...options, field: value }); Regenerate calls update(options)
```

### Skeleton C: file processor
```tsx
const [files, setFiles] = useState<File[]>([]);
<FileDropzone accept="image/*" multiple maxSizeBytes={25 * 1024 * 1024} onFilesSelected={setFiles}
  hint="PNG, JPG or WebP" />
// Process with async logic in an event handler (or a Web Worker for heavy work, recipes.md §9).
// Show progress/disabled state while processing; offer downloadBlob() for results;
// revoke object URLs you create for previews on cleanup.
```

### Skeleton D: calculator
Labelled inputs in `grid gap-4 sm:grid-cols-2`, parsed and validated in `logic.ts` (return
`{ value, error }`), results in cards with `CopyButton`. Compute live with `useMemo`; no "Calculate" button needed.

---

## 2. The four states every tool must handle

| State | Behaviour |
| --- | --- |
| **Empty** (initial) | Helpful placeholders ("Paste JSON here…"), output placeholder ("Formatted JSON appears here"). No red errors. Offer "Load sample" where it helps understanding. |
| **Working** | Live tools: `useDeferredValue` keeps typing smooth. Long async work: disable the trigger, show a spinner (`Loader2` with `animate-spin`) and progress text. |
| **Error** | Inline, specific, actionable, next to the input (`CodeTextarea error` / `role="alert"` block). Keep the last valid output only if clearly marked; otherwise clear it. Never use a toast for validation errors. |
| **Success** | Output visible; optional status line (e.g. "✓ Valid JSON", `text-success`, `role="status"`). Copy/Download enabled. |

---

## 3. Writing (microcopy)

- **Errors** say *what* is wrong, *where*, and ideally *how to fix it*:
  ✅ `Line 3, column 5: Expected ',' or '}' after property value but found '"'`
  ✅ `Invalid character '@' at position 9.`
  ❌ `Error`, `Invalid input`, `Something went wrong`
- Tone: neutral, concise, no blame, no exclamation marks. Sentence case for labels and buttons
  ("Load sample", "Copy all"), Title Case for tool names.
- Toasts confirm actions only ("Copied to clipboard", "Preferences exported"). Keep them under ~5 words.
- Names: `name` is what the tool is ("Base64 Encoder / Decoder"); `shortDescription` is what it does
  for the user, starting with a verb ("Encode and decode Base64 with full UTF-8…").
- Privacy reassurance where relevant (generators, file tools): "Generated locally … never stored or sent anywhere."

---

## 4. Interaction conventions

- **Live by default:** recompute on change; no "Run" button for cheap operations. Heavy operations
  (big files, WASM) use an explicit action button.
- **Header actions** (`ToolPageShell actions`): tool-level commands such as Load sample, Regenerate,
  Swap. Reset is provided via `onReset`. Favorite is automatic.
- **Copy & download:** always via `CopyButton` / `CodeTextarea downloadFileName` / `downloadBlob`.
  Use meaningful file names (`data.min.json`, `encoded.txt`).
- **Dependent options:** disable (don't hide) options that don't apply in the current mode, e.g.
  Indent when Minify is on, URL-safe in decode mode, and add a short hint explaining why.
- **Keyboard:** global shortcuts belong to the shell (⌘K, `/`). Tools shouldn't register global
  shortcuts. If one is ever needed, scope it to the tool and document it.
- **Persistence:** tools don't persist inputs. Bookmarkable options go in the URL (`recipes.md` §8). Never use the global store.

---

## 5. Accessibility checklist (WCAG 2.2 AA intent)

- [ ] Every input/select/switch/slider has a visible `<Label htmlFor>` (ids from `useId()`).
- [ ] Icon-only buttons have `aria-label` (and `title` for a tooltip).
- [ ] Errors: `role="alert"`; the field gets `aria-invalid` and `aria-describedby` (`CodeTextarea` does this).
- [ ] Status changes (valid/invalid, counts): `role="status"` / `aria-live="polite"`.
- [ ] Toggle buttons use `aria-pressed`; radio-like groups use `role="radiogroup"`/`role="radio"` + `aria-checked`.
- [ ] Everything works by keyboard: Tab order is logical, focus is visible (`focus-visible:ring-[3px] ring-ring/50`), and there are no keyboard traps.
- [ ] Decorative icons have `aria-hidden`.
- [ ] Color is never the only signal (pair it with an icon or text: "✓ Valid JSON").
- [ ] Text contrast comes from the tokens; check custom tints in **both** themes.
- [ ] Motion: rely on `tw-animate-css`; `index.css` already honours `prefers-reduced-motion`.
- [ ] Headings: the tool's `h1` comes from `ToolPageShell`. Inside a tool use `h2`/`h3` or labelled `section`s.

---

## 6. Responsive & theming rules

- Mobile first. Test at ~375 px: options wrap (`flex-wrap`), `SplitPane` stacks, long values wrap
  (`break-all` for passwords/hashes, `break-words` for messages), no horizontal page scroll.
- Breakpoints: `sm` 640, `md` 768 (sidebar appears), `lg` 1024 (split panes go side by side), `xl`/`2xl` (more grid columns).
- Use semantic tokens only (`bg-card`, `text-muted-foreground`, `text-success`, `bg-destructive/10`…).
  Never hard-code hex colors or `dark:` overrides for colors the tokens already handle.
- Textareas for large content: `min-h-[22rem] lg:min-h-[32rem]` (see json-formatter) via `minHeightClassName`.

---

## 7. Review checklist for a tool's UI

- [ ] Archetype layout followed; options bar and spacing match the existing tools.
- [ ] Empty / working / error / success states handled (§2).
- [ ] Copy uses tool-kit components; download names are meaningful.
- [ ] Reset restores everything; sample data (if any) is realistic and safe.
- [ ] Accessibility checklist (§5) passes.
- [ ] Checked in light, dark and mobile widths.
