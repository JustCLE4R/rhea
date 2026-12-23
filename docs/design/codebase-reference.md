# Codebase Reference (APIs you can use)

> **Related:** [frontend.md](frontend.md) · [tools.md](tools.md) · [recipes.md](recipes.md). Index: [README.md](README.md).

Exact exports and props of the shared frontend modules and `@rhea/shared`, so you don't have
to open every file. **Keep this in sync when you change a public signature.** Paths are relative
to `frontend/src/` unless noted. Import with the `@/` alias.

Who may import what: tools → `@/components/*`, `@/lib/*`, `@/registry/types`, `@rhea/shared`, npm
(see `tools.md` §5).

---

## 1. Registry: `@/registry/*`

### `@/registry/types` (tools may import)
`ToolCategory`, `ExecutionMode`, `ToolDefinition`, `CategoryMeta` (definitions in `tools.md` §3).

### `@/registry/categories` (app code only)
| Export | Signature |
| --- | --- |
| `categories` | `CategoryMeta[]` in display order: developer, productivity, generators, image, pdf, media, network, ai |
| `categoryMap` | `Map<ToolCategory, CategoryMeta>` |
| `isToolCategory(id)` | `(id: string) => id is ToolCategory` |
| `getCategory(id)` | `(id: string) => CategoryMeta \| undefined` |

### `@/registry` (index; app code only, never from tools or tool-kit)
| Export | Signature |
| --- | --- |
| `toolRegistry` | `ToolDefinition[]` sorted by name |
| `toolMap` | `Map<slug, ToolDefinition>` |
| `getToolBySlug(slug)` / `getToolById(id)` | `→ ToolDefinition \| undefined` |
| `resolveToolIds(ids)` | `(ids: readonly string[]) => ToolDefinition[]`: keeps order, drops unknown ids |
| `getToolsByCategory(cat)` | `→ ToolDefinition[]` |
| `categoryCounts` | `CategoryWithCount[]` (`CategoryMeta & { count }`), all categories in display order |
| `searchTools(query, tools = toolRegistry)` | Case-insensitive; all whitespace-separated terms must match name/descriptions/category/keywords; empty query returns all |

---

## 2. Preferences store: `@/store/preferences` (app + tool-kit only; not tools)

```ts
usePreferences: UseBoundStore<…PreferencesState>   // zustand hook; also .getState() / .setState()

interface PreferencesData {
  favorites: string[];        // tool ids, max 500
  recentTools: string[];      // tool ids, most recent first, max 8
  theme: 'system' | 'light' | 'dark';
  sidebarCollapsed: boolean;
}
actions: toggleFavorite(id), recordToolVisit(id) /* no-op if already first */, clearRecentTools(),
         setTheme(theme), setSidebarCollapsed(bool), toggleSidebar(), importPreferences(PreferencesExport)
```
| Other export | Meaning |
| --- | --- |
| `PREFERENCES_STORAGE_KEY` | `'tools-preferences'` (mirrored in `frontend/index.html`) |
| `MAX_RECENT_TOOLS` | `8` |
| `defaultPreferences` | Initial data (use in tests: `usePreferences.setState(defaultPreferences)`) |
| `themeSchema`, `Theme` | Zod enum + type |
| `PREFERENCES_EXPORT_FORMAT`, `preferencesExportSchema`, `PreferencesExport` | Export file format `{ format: 'tools-preferences', version: 1, exportedAt?, favorites, recentTools, theme?, sidebarCollapsed? }` |
| `buildPreferencesExport(state)` | `→ PreferencesExport` |
| `parsePreferencesFile(text)` | `→ { ok: true, data } \| { ok: false, error: string }` (never throws) |

---

## 3. Tool-kit: `@/components/tool-kit/<Name>` (tools may import)

Import each component from its own file, e.g. `import { CodeTextarea } from '@/components/tool-kit/CodeTextarea'`.
There is no barrel file.

### `ToolPageShell`
```ts
{ meta: ToolDefinition; children: ReactNode; actions?: ReactNode; onReset?: () => void }
```
Breadcrumb (Dashboard / Category / Tool), icon, `h1` name, description, category badge,
`ExecutionModeBadge variant="long"`, then `actions`, a Reset button (if `onReset`), and the labeled
`FavoriteButton`. Sets `document.title` to `"<name> · Tools"` and restores it on unmount.
`children` render in a `flex flex-col gap-6` container, so sibling sections (options bar, alerts, results)
are spaced automatically; a tool may still pass one wrapper with its own gap.

### `CodeEditor`
```ts
type CodeLanguage =
  | 'plain' | 'json' | 'sql' | 'xml' | 'html' | 'yaml' | 'toml'
  | 'csv' | 'typescript' | 'javascript' | 'markdown' | 'env' | 'css'
  | 'java' | 'csharp' | 'prisma';   // zero-dependency stream tokenizers (D30)
type SqlEditorDialect = 'postgresql' | 'mysql' | 'sqlite' | 'sql';

{
  label: string; value: string;
  onChange?: (value: string) => void;   // omit (or pass readOnly) → read-only output block
  language: CodeLanguage;
  sqlDialect?: SqlEditorDialect;        // default 'postgresql' when language === 'sql'
  readOnly?: boolean;
  placeholder?: string;
  minHeight?: string; maxHeight?: string;
  minHeightClassName?: string;          // default 'min-h-72'
  lineNumbers?: boolean;                // default true
  wordWrap?: boolean;                   // default true
  error?: string | null;                // red banner (role="alert") + aria-invalid
  errorLine?: number;                   // 1-based line highlighted softly in red
  downloadFileName?: string;            // shows Download button
  downloadMimeType?: string;            // default 'text/plain'
  copyable?: boolean;                   // default: true when read-only
  actions?: ReactNode;
  className?: string; id?: string;
}
detectLanguageFromFilename(filename: string): CodeLanguage
LANGUAGE_LABELS: Record<CodeLanguage, string>
```
Lazy-loads `CodeEditorInner` (`React.lazy` + `<Suspense>`) and dynamically imports only the active language grammar via `language-loaders.ts`.

### `CodeTextarea`
```ts
{
  label: string; value: string;
  onChange?: (value: string) => void;   // omit → read-only output block
  placeholder?: string;
  error?: string | null;                // red banner (role="alert") + aria-invalid
  downloadFileName?: string;            // shows Download button
  downloadMimeType?: string;            // default 'text/plain'
  copyable?: boolean;                   // default: true when read-only
  actions?: ReactNode;                  // extra toolbar controls (left of built-ins)
  minHeightClassName?: string;          // default 'min-h-72'
  className?: string; id?: string;      // id defaults to useId()
}
```
Toolbar shows `N chars · N lines · size` (code points, `\n`-lines, UTF-8 bytes) and Clear when editable.

### `CopyButton`
```ts
{ value: string; label?: string; successMessage?: string /* 'Copied to clipboard' */ } & ButtonProps (minus value/onClick/children)
```
Defaults: `variant="outline"`; size `sm` with label, `icon-sm` without. Disabled when `value === ''`.
On click: `navigator.clipboard.writeText` → checkmark for 1.5 s + `toast.success`; failure → `toast.error`.

### `SplitPane`
`{ children: ReactNode; className?: string }`: `grid grid-cols-1 gap-4 lg:grid-cols-2`.

### `OptionsBar` / `SelectOption` / `ToggleOption` (one file each)
```ts
OptionsBar:   { children: ReactNode; className?: string }
SelectOption: <T extends string>{ label: string; value: T; options: readonly { value: T; label: string }[];
                onValueChange: (value: T) => void; disabled?: boolean; triggerClassName?: string /* e.g. 'w-36' */; className?: string }
ToggleOption: { label: string; checked: boolean; onCheckedChange: (checked: boolean) => void;
                disabled?: boolean; hint?: string /* tooltip (title) on the label */; className?: string }
```
`OptionsBar` is a wrapping row (`flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3`)
that holds `SelectOption` (labelled shadcn `Select`) and `ToggleOption` (labelled `Switch`) controls.
Tests: `option-controls.test.tsx`.

### `FileDropzone`
```ts
{
  onFilesSelected: (files: File[]) => void;
  accept?: string;            // <input accept> syntax: 'image/*', '.png', 'application/pdf', comma-separated
  multiple?: boolean;         // default false (extra files ignored)
  maxSizeBytes?: number;
  disabled?: boolean;
  onFilesRejected?: (rejections: FileRejection[]) => void;   // default: toast.error per file
  label?: string;             // default 'Drop files here or click to browse'
  hint?: string; className?: string;
}
interface FileRejection { file: File; reason: 'type' | 'size'; message: string }
matchesAccept(file: Pick<File,'name'|'type'>, accept?: string): boolean   // exported for tests
```
Keyboard accessible (Enter/Space opens the picker); re-selecting the same file works.

### `ExecutionModeBadge`
`{ mode: ExecutionMode; variant?: 'short' | 'long'; className?: string }`: `short` = "Local"/"Server";
`long` = "Runs locally in your browser" / "Processed on the server" / "Queued background job on the server".

### `FavoriteButton`
`{ toolId: string; toolName: string; variant?: 'icon' | 'labeled'; className?: string }`: reads and
toggles the store; `aria-pressed`; stops click propagation (safe inside cards).

### `useSandboxFrame` (`SandboxFrame.tsx`)
`useSandboxFrame<TOut, TIn>(src, title) → { frame, ready, post(msg), subscribe(listener) → unsubscribe, reload() }`.
Renders a hidden `<iframe sandbox="allow-scripts">` for one of the `/sandbox/*.html` pages (opaque origin, own CSP, D28),
accepts messages only from that frame, and flips `ready` on `{ type: 'ready' }`. Render `frame` once in the tool.

### `useJsRunner` / `ConsoleOutput` (`JsRunner.tsx`)
`useJsRunner() → { frame, ready, status: 'idle' | 'running' | 'finished' | 'timeout' | 'stopped', durationMs, entries, errorLine, run(code, timeoutMs), stop(), clear() }`
runs JavaScript in `/sandbox/js-runner.html` (Worker, no network/eval, time limit). `ConsoleOutput { entries; className? }`
renders the console (`role="log"`, copy button). Used by the JavaScript Playground.

### `ToolErrorBoundary` / `ToolSkeleton` (used by `ToolHostPage`)
`ToolErrorBoundary { children; toolName?: string; resetKey?: string }`: inline alert with the
error message and a "Reset tool" button. It resets when `resetKey` changes and detects chunk-load
failures (offers "Reload page"). `ToolSkeleton` takes no props.

---

## 4. Catalog & layout components (app code)

| Component | Props |
| --- | --- |
| `catalog/ToolCard` | `{ tool: ToolDefinition }`: whole card is a link (overlay), star stays clickable |
| `catalog/ToolCard` → `ToolGrid` | `{ tools: readonly ToolDefinition[] }`: responsive 1/2/3/4-column grid |
| `catalog/ToolChipRow` | `{ title: string; icon: LucideIcon; tools; action?: ReactNode }`: renders nothing when `tools` is empty |
| `catalog/EmptyState` | `{ icon: LucideIcon; title: string; description?: ReactNode; action?: ReactNode }` |
| `layout/AppShell` | Root route component (renders `<Outlet/>` and `Footer`) |
| `layout/Footer` | `{ onOpenSearch?: () => void }`: bottom workspace bar with brand, privacy note, tool count, and `⌘K` / `Ctrl K` trigger |
| `layout/SidebarNav` | `{ collapsed?: boolean; onNavigate?: () => void }` |
| `layout/CommandSearch` | `{ open: boolean; onOpenChange(open): void }` (registers global shortcuts) |
| `layout/SettingsDialog` | `{ open: boolean; onOpenChange(open): void }` |
| `layout/ThemeToggle` | no props; also exports `THEME_OPTIONS` (`{ value, label, icon }[]`) |
| `pages/NotFoundPage` | `{ title?: string; description?: string }` |

UI primitives in `components/ui/` are standard shadcn/ui (new-york): `badge, button, card, command,
dialog, dropdown-menu, input, label, scroll-area, select, separator, sheet, skeleton, slider, sonner,
switch, tabs, textarea, tooltip`. Button sizes: `default, xs, sm, lg, icon, icon-xs, icon-sm, icon-lg`;
variants: `default, destructive, outline, secondary, ghost, link`. `SelectTrigger` accepts `size="sm"`.

---

## 5. Lib: `@/lib/*` (tools may import)

| Module | Exports |
| --- | --- |
| `@/lib/utils` | `cn(...classes)`: clsx + tailwind-merge |
| `@/lib/format` | `formatNumber(n)` (en-US grouping), `formatBytes(bytes)` ("1.5 KB"), `getTextStats(text) → { chars (code points), lines, bytes (UTF-8) }` |
| `@/lib/download` | `downloadText(content, fileName, mimeType = 'text/plain')`, `downloadBlob(blob, fileName)` |
| `@/lib/theme` | `ThemePreference`, `ResolvedTheme`, `systemPrefersDark()`, `resolveTheme(theme, prefersDark?)`, `applyTheme(resolved)`, `onSystemThemeChange(cb) → unsubscribe` |
| `@/lib/platform` | `isApplePlatform()`: ⌘ vs Ctrl labels |
| `@/lib/site` | `SITE_NAME` (`'Rhea'`), the single place to rebrand (plus `<title>` in `index.html`) |
| `@/lib/pdf-text` | `inspectPdf(bytes, signal?) → {totalPages, problem}`, `extractPdfPageTexts({pdfBytes, pageNumbers, signal?, onPage?})`, `classifyPdfError(err)`, `textItemsToText(items)` (text layer of PDF pages via the shared pdf.js setup; `problem.kind` is `encrypted` / `invalid` / `failed`) |
| `@/lib/pdf-thumbnails` | `getPdfJs()` (configured pdfjs module, shared with `pdf-text`), `renderPdfThumbnails(opts) → Promise<RenderPdfThumbnailsOutcome>`, `renderSinglePdfPage(bytes, pageNumber, opts?)`, `computePreviewScale(wPt, hPt, maxPx?)`, `revokePreviewUrls(urls)`, `DEFAULT_THUMBNAIL_MAX_PAGES` (dynamically imports `pdfjs-dist` + local Vite worker on demand; never imported by app shell) |
| `@/lib/api-client` | `apiFetch<T>(path, schema: ZodType<T>, init?) → Promise<T>`: same-origin `/api/v1` + path, parses JSON with `schema`; non-2xx throws `ApiError` (`.problem: ProblemDetails`). Used by the server tools through their own `api.ts` (`media-downloader`, `url-shortener`) |
| `@/lib/sql-ddl` | `parseDdl(sql) → { tables: DdlTable[]; errors: { message, line }[] }` (CREATE TABLE + ALTER TABLE ADD FK/PK; MySQL/PostgreSQL/SQLite/SQL Server subset; never throws), `columnKind(column) → ColumnKind`, `stripSqlComments`, `SAMPLE_DDL`, `MAX_DDL_LENGTH` |
| `@/lib/sandbox-console` | `formatSerialized(value)`, `formatConsoleArgs(args)`, `appendConsoleEntry(entries, entry)` (caps at `MAX_CONSOLE_ENTRIES`), types `SerializedValue`, `ConsoleEntry`, `ConsoleLevel` — formats values posted by `/sandbox/js-runner.js` |
| `@/lib/editor-history` | Undo history for the canvas editors (`text-to-image`, `photo-collage`; D72, D73). Pure: `History<T>`, `createHistory(present)`, `commit(history, next, key?, limit?)` (a repeated `key` joins one step; `HISTORY_LIMIT` 100), `breakCoalescing`, `undo`, `redo`, `canUndo`, `canRedo` |
| `@/lib/editor-maths` | Pure helpers for editor documents: `clampNumber(value, min, max, fallback)` (never `NaN`), `normalizeColor(value, fallback)`, `normalizeRotation(degrees)`, `gradientLine(width, height, angleDeg)` |
| `@/lib/image-export` | Pure export planning for the canvas editors (D51): `EXPORT_FORMATS` (PNG, JPEG, WebP), `EXPORT_SCALES` (1, 2, 3), `exportFormat(id)`, `planExport(canvasWidth, canvasHeight, scale) → ExportPlan` (`MAX_EXPORT_SIDE` 8192, `MAX_EXPORT_PIXELS` 32 MP, plain message when over), `safeFileName(text, fallback, extension)`, types `ExportFormat`, `ExportScale` |
| `@/lib/image-input` | Pure checks on a picture file before it is decoded: `sniffImageKind(bytes) → ImageKind \| null` (png, jpeg, gif, webp, bmp, avif, heic), `sniffImageSize(bytes)` (from the header), `mimeForKind(kind)`, `imageFileProblem(file, header, rules: ImageFileRules)` (type, bytes and pixel caps, plain messages) |
| `@/lib/image-canvas` | The DOM side of the canvas editors, apart from the pure modules above so a tool's `logic.ts` never imports it: `readImageHead(file)`, `decodeImageFile(file, rules) → ImageBitmap` (header check first), `encodeCanvas(canvas, format, quality) → Blob` (throws when the browser returns nothing or another type; releases the canvas), `canCopyImage()`, `copyImageToClipboard(blob: Promise<Blob>)` (PNG; call it inside the click so the gesture still counts). Imported only from inside tools, never from `meta.ts`, `registry/` or the app shell |

---

## 6. App: `@/app/*`

| Export | Purpose |
| --- | --- |
| `app/router` → `router` | The app router (browser history) |
| `app/router` → `createAppRouter({ history? })` | Factory; tests pass `createMemoryHistory({ initialEntries: ['/tools/x'] })` |
| `app/router` → `DashboardSearch` / `ExecutionFilter` | `{ q?: string; category?: ToolCategory; mode?: 'local' \| 'server' }` |
| `app/providers` → `Providers` | TooltipProvider + ThemeSync + `<Toaster position="bottom-right" closeButton />` |

Integration-test pattern (from `app/app.test.tsx`):
```tsx
const router = createAppRouter({ history: createMemoryHistory({ initialEntries: ['/tools/json-formatter'] }) });
render(<Providers><RouterProvider router={router} /></Providers>);
expect(await screen.findByRole('heading', { level: 1, name: 'JSON Formatter & Validator' })).toBeInTheDocument();
```

---

## 7. `@rhea/shared` (`shared/src/`)

| Export | Definition |
| --- | --- |
| `API_BASE_PATH` | `'/api/v1'` |
| `problemDetailsSchema` / `ProblemDetails` | `{ type (default 'about:blank'), title, status (100–599), detail?, instance?, requestId?, code? }` (RFC 9457; `code` = machine-readable extension, e.g. `MEDIA_PRIVATE`) |
| `healthResponseSchema` / `HealthResponse` | `{ status: 'ok', service, timestamp }` (`GET /api/v1/health`) |
| `helloResponseSchema` / `HelloResponse` | `{ message, service, timestamp }` (`GET /api/v1/hello`) |
| `jobStatusSchema` / `JobStatus` | `'queued' \| 'active' \| 'completed' \| 'failed' \| 'expired'` |
| `jobSchema` / `Job` | `{ id, toolId, status, progress (0–100), errorMessage?, createdAt (ISO), expiresAt? }` |
| `enqueueJobResponseSchema` / `EnqueueJobResponse` | `{ jobId }`, meant for a generic `POST /api/v1/jobs` (202). **No route uses `jobSchema` / `enqueueJobResponseSchema` yet**; the Media Downloader has its own job contracts below. The generic job/file flow is planned with Batch 4.6 |
| `MEDIA_DOWNLOADER_BASE`, `MEDIA_JOB_TOKEN_HEADER` | `'/media-downloader'` (under `API_BASE_PATH`), `'x-job-token'` |
| `mediaErrorCodeSchema` / `MediaErrorCode` | All Media Downloader error codes (`media-downloader.md` §4) |
| `inspectMediaRequestSchema` | `{ url }` (≤ 2048 chars) → `POST /media-downloader/inspect` |
| `mediaInfoSchema` / `MediaInfo` | `{ mediaId, expiresAt, platform, platformName, extractorKey, id, title, description, originalUrl, canonicalUrl, uploader, uploaderUrl, thumbnail, duration, uploadDate, viewCount, likeCount, ageLimit, availability, requiresAuthentication, downloadable, unavailableReason, formats, options, subtitles }` (unknown values are `null`) |
| `mediaFormatSchema` / `mediaDownloadOptionSchema` / `subtitleTrackSchema` | Raw source format (`type: video \| audio \| video-only`, codecs, size, `downloadable`); curated selection (`formatId` may be `video+audio`, `requiresMerge`); subtitle language + formats |
| `createMediaJobRequestSchema` / `CreateMediaJobRequest` | Discriminated on `kind`: `video` {mediaId, formatId}, `audio` {…, audioFormat}, `subtitle` {mediaId, language, automatic, subtitleFormat} |
| `createMediaJobResponseSchema` | `{ jobId, accessToken, status }` (202) |
| `mediaJobStatusSchema` / `mediaJobSchema` / `MediaJob` | `queued \| inspecting \| downloading \| processing \| completed \| failed \| cancelled \| expired`; job DTO with progress, bytes, speed, eta, fileName/fileSize/mimeType, error {code, message}, timestamps |
| `mediaPlatformsResponseSchema`, `mediaDownloaderHealthSchema` | `GET /media-downloader/platforms`, `GET /media-downloader/health` |
| `URL_SHORTENER_BASE`, `SHORT_LINK_PATH_PREFIX`, `SHORT_LINK_OWNER_TOKEN_HEADER` | `'/url-shortener'` (under `API_BASE_PATH`), `'/s/'` (public preview page + `/go` redirect + `/image`, outside `/api`), `'x-owner-token'` |
| `SHORT_CODE_PATTERN`, `SHORT_CODE_ALPHABET`, `SHORT_CODE_LENGTH`, `SHORT_LINK_TARGET_MAX_LENGTH` | Codes are lowercase `a-z0-9-`, 3–32 chars, no leading/trailing/double `-`; random codes are 8 chars from a look-alike-free alphabet; targets ≤ 2048 chars |
| `urlShortenerErrorCodeSchema` / `UrlShortenerErrorCode` | `INVALID_REQUEST`, `INVALID_URL`, `PRIVATE_URL_NOT_ALLOWED`, `SELF_REFERENCE_NOT_ALLOWED`, `INVALID_ALIAS`, `ALIAS_TAKEN` (409), `LINK_NOT_FOUND` (404), `LINK_EXPIRED` (410), `LINK_BLOCKED` (403; the destination now resolves to a non-public address), `RATE_LIMITED`, `SERVICE_DISABLED`, `INTERNAL_ERROR` |
| `shortLinkExpirySchema` / `SHORT_LINK_EXPIRY_MS` | `never \| 1h \| 1d \| 7d \| 30d \| 90d \| 365d` and their durations (`null` = never) |
| `createShortLinkRequestSchema` / `CreateShortLinkRequest` | `{ url, alias?, expiresIn (default 'never') }` → `POST /url-shortener/links` (201); empty alias = random code |
| `shortLinkSchema` / `ShortLink` | `{ code, shortPath, targetUrl, createdAt, expiresAt, previewCount, clickCount, expired }` (`previewCount` = times the preview page was opened; `clickCount` = visitors who clicked Continue) (`GET /url-shortener/links/:code` with `x-owner-token`) |
| `createShortLinkResponseSchema` | `ShortLink` + `ownerToken` (returned once; only its SHA-256 is stored) |
| `deleteShortLinkResponseSchema`, `urlShortenerHealthSchema` | `{ code, deleted: true }` (`DELETE /url-shortener/links/:code`); `{ status: 'ok' \| 'disabled', timestamp }` (`GET /url-shortener/health`) |

Rules: Zod + TypeScript only; no React, no Node-only APIs (ESLint-enforced). Shipped as TS source
(`exports: "./src/index.ts"`); consumers compile it.

---

## 8. Starter tool internals (for reference; never import across tools)

| Tool | Key `logic.ts` exports |
| --- | --- |
| `json-formatter` | `formatJson(input, { indent: '2'\|'4'\|'tab', minify, sortKeys }) → { output, error: JsonErrorInfo \| null }`, `locateJsonError` (own strict scanner for consistent line/column across browsers), `sortKeysDeep`, `getLineColumn`, `formatJsonError`, `SAMPLE_JSON` |
| `base64-codec` | `convertBase64(input, 'encode'\|'decode', { urlSafe, omitPadding }) → { output, error }`, `encodeBase64`, `decodeBase64`, `encodeBytes`, `decodeToBytes` (UTF-8 safe, lenient URL-safe/unpadded decoding, fatal UTF-8 check) |
| `password-generator` | `generatePasswords(options, count, source?) → { passwords, error }`, `generatePassword`, `randomInt` (rejection sampling), `getActiveCharsets`, `getPoolSize`, `calculateEntropy`, `getStrength`, `passwordOptionsSchema`, `RandomSource` |

If a second tool needs one of these, **copy** it, or promote it to `@/lib/` in a separate change with tests.
