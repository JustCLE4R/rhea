import { AlertCircle, Loader2, ScanText, ShieldCheck, Square, Trash2 } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { CodeEditor, type CodeLanguage } from '@/components/tool-kit/CodeEditor';
import { CodeTextarea } from '@/components/tool-kit/CodeTextarea';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatBytes, formatNumber } from '@/lib/format';
import { inspectPdf } from '@/lib/pdf-text';
import { DEFAULT_THUMBNAIL_MAX_PAGES, renderPdfThumbnails, revokePreviewUrls } from '@/lib/pdf-thumbnails';
import { cn } from '@/lib/utils';
import { AreaEditor } from './areas';
import {
  ACCEPTED_TYPES,
  DEFAULT_LANGUAGE,
  DEFAULT_MODE,
  DEFAULT_PREPROCESS,
  INVERT_OPTIONS,
  MAX_PAGES_PER_RUN,
  MAX_PDF_BYTES,
  OCR_LANGUAGE_OPTIONS,
  OCR_MODE_OPTIONS,
  UPSCALE_OPTIONS,
  buildOutput,
  classifyFile,
  describeAreaResult,
  describeProgress,
  fileProblem,
  hasPdfMagic,
  imageHeaderProblem,
  outputFileName,
  overallProgress,
  parsePageRange,
  summarize,
  type OcrArea,
  type OcrLanguage,
  type OcrMode,
  type OcrProgress,
  type PageResult,
  type PreprocessSettings,
  type Size,
} from './logic';
import { toolMeta } from './meta';
import { createOcrEngine, inspectImage, type OcrJob } from './ocr';

/** Languages offered for Code mode output. Shell and anything unlisted stay `plain`. */
const CODE_LANGUAGE_OPTIONS: readonly { value: CodeLanguage; label: string }[] = [
  { value: 'plain', label: 'Plain / shell' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'sql', label: 'SQL' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'xml', label: 'XML' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'toml', label: 'TOML' },
  { value: 'env', label: '.env' },
  { value: 'java', label: 'Java' },
  { value: 'csharp', label: 'C#' },
  { value: 'prisma', label: 'Prisma' },
];

interface ImageSource {
  kind: 'image';
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

interface PdfSource {
  kind: 'pdf';
  file: File;
  bytes: Uint8Array;
  pageCount: number;
}

type Source = ImageSource | PdfSource;

interface Result {
  /** One block per PDF page, or one per area when the image was read by areas. */
  pages: PageResult[];
  /** What the blocks are: pages (or the one image) or areas (D76). */
  unit: 'page' | 'area';
  mode: OcrMode;
  notes: string[];
  fileName: string;
}

/** "area" or "areas", "page" or "pages". */
const noun = (unit: 'page' | 'area', count: number) => `${unit}${count === 1 ? '' : 's'}`;

function Banner({ tone, children }: { tone: 'error' | 'warning'; children: ReactNode }) {
  const isError = tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-lg border p-3 text-sm', isError ? 'border-destructive/40 bg-destructive/5' : 'border-warning/40 bg-warning/10')}
    >
      <AlertCircle className={cn('mt-0.5 size-4 shrink-0', isError ? 'text-destructive' : 'text-warning')} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export default function OcrTool() {
  const rangeId = useId();
  const [engine] = useState(() => createOcrEngine());

  const [source, setSource] = useState<Source | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  // The parts of an image to read, drawn on its preview (D76). Tool state only: never in the URL, the store or storage.
  const [areas, setAreas] = useState<OcrArea[]>([]);
  /** The upright size of the picture the areas are drawn on, known once the preview has loaded. */
  const [imageSize, setImageSize] = useState<Size | null>(null);
  const [language, setLanguage] = useState<OcrLanguage>(DEFAULT_LANGUAGE);
  const [mode, setMode] = useState<OcrMode>(DEFAULT_MODE);
  const [preprocess, setPreprocess] = useState<PreprocessSettings>(DEFAULT_PREPROCESS);
  const [ocrEveryPage, setOcrEveryPage] = useState(false);
  const [rangeExpr, setRangeExpr] = useState('');
  const [codeLanguage, setCodeLanguage] = useState<CodeLanguage>('plain');

  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [thumbLimit, setThumbLimit] = useState(DEFAULT_THUMBNAIL_MAX_PAGES);
  const [thumbsLoading, setThumbsLoading] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [text, setText] = useState('');

  const previewUrlRef = useRef<string | null>(null);
  const thumbUrlsRef = useRef<Set<string>>(new Set());
  const thumbAbortRef = useRef<AbortController | null>(null);
  const loadSeq = useRef(0);
  const runSeq = useRef(0);

  useEffect(() => {
    const thumbUrls = thumbUrlsRef.current;
    return () => {
      engine.dispose();
      thumbAbortRef.current?.abort();
      revokePreviewUrls(thumbUrls);
      thumbUrls.clear();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [engine]);

  // Ctrl/Cmd+V of a screenshot anywhere on the page. Text pastes are left alone, so the output stays editable.
  const handlePaste = useEffectEvent((event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData?.items ?? [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null && file.type.startsWith('image/'));
    const pasted = files[0];
    if (!pasted) return;
    event.preventDefault();
    void loadFile(pasted);
  });
  useEffect(() => {
    const listener = (event: ClipboardEvent) => handlePaste(event);
    window.addEventListener('paste', listener);
    return () => window.removeEventListener('paste', listener);
  }, []);

  const range = useMemo(() => (source?.kind === 'pdf' ? parsePageRange(rangeExpr, source.pageCount) : null), [source, rangeExpr]);
  const selectedPages = useMemo(() => new Set(range?.pages ?? []), [range]);
  const summary = useMemo(() => (result ? summarize(result.pages) : null), [result]);
  const overall = progress ? overallProgress(progress) : 0;

  const updatePreprocess = (patch: Partial<PreprocessSettings>) => setPreprocess((current) => ({ ...current, ...patch }));

  function clearThumbs() {
    thumbAbortRef.current?.abort();
    revokePreviewUrls(thumbUrlsRef.current);
    thumbUrlsRef.current.clear();
    setThumbs({});
    setThumbLimit(DEFAULT_THUMBNAIL_MAX_PAGES);
    setThumbsLoading(false);
  }

  function clearSource() {
    loadSeq.current += 1;
    clearThumbs();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setSource(null);
    // Loading another file, or removing this one, drops its areas.
    setAreas([]);
    setImageSize(null);
    setRangeExpr('');
    setLoadingSource(false);
  }

  function clearResult() {
    setResult(null);
    setText('');
  }

  function startThumbs(bytes: Uint8Array, pageNumbers: readonly number[]) {
    thumbAbortRef.current?.abort();
    const controller = new AbortController();
    thumbAbortRef.current = controller;
    setThumbsLoading(true);
    void renderPdfThumbnails({
      pdfBytes: bytes,
      pageNumbers,
      maxDimensionPx: 200,
      signal: controller.signal,
      onPageRendered: (item) => {
        thumbUrlsRef.current.add(item.objectUrl);
        setThumbs((current) => ({ ...current, [item.pageNumber]: item.objectUrl }));
      },
    }).finally(() => {
      if (!controller.signal.aborted) setThumbsLoading(false);
    });
  }

  async function loadFile(file: File) {
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    engine.cancel();
    runSeq.current += 1;
    setRunning(false);
    setProgress(null);
    clearSource();
    clearResult();
    setError(null);
    setNotice(null);
    const seq = loadSeq.current;
    setLoadingSource(true);

    try {
      if (classifyFile(file) === 'pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (seq !== loadSeq.current) return;
        if (!hasPdfMagic(bytes)) {
          setError(`${file.name} is not a valid PDF, or it is damaged.`);
          return;
        }
        const info = await inspectPdf(bytes);
        if (seq !== loadSeq.current) return;
        if (info.problem) {
          setError(`${file.name}: ${info.problem.message}`);
          return;
        }
        setSource({ kind: 'pdf', file, bytes, pageCount: info.totalPages });
        setRangeExpr(info.totalPages > MAX_PAGES_PER_RUN ? `1-${MAX_PAGES_PER_RUN}` : '');
        startThumbs(bytes, Array.from({ length: Math.min(info.totalPages, DEFAULT_THUMBNAIL_MAX_PAGES) }, (_, index) => index + 1));
      } else {
        const header = await inspectImage(file);
        if (seq !== loadSeq.current) return;
        const headerProblem = imageHeaderProblem(header, file.name);
        if (headerProblem || !header) {
          setError(headerProblem ?? `${file.name} could not be read as an image.`);
          return;
        }
        const previewUrl = URL.createObjectURL(file);
        previewUrlRef.current = previewUrl;
        setSource({ kind: 'image', file, previewUrl, width: header.width, height: header.height });
      }
    } catch {
      if (seq === loadSeq.current) setError(`${file.name} could not be read.`);
    } finally {
      if (seq === loadSeq.current) setLoadingSource(false);
    }
  }

  function loadMoreThumbs() {
    if (source?.kind !== 'pdf') return;
    const next = Math.min(source.pageCount, thumbLimit + DEFAULT_THUMBNAIL_MAX_PAGES);
    const missing: number[] = [];
    for (let page = thumbLimit + 1; page <= next; page += 1) if (!thumbs[page]) missing.push(page);
    setThumbLimit(next);
    if (missing.length > 0) startThumbs(source.bytes, missing);
  }

  async function handleRun() {
    if (!source || running || range?.error || (range && range.pages.length === 0)) return;
    const seq = (runSeq.current += 1);
    // With areas drawn, only they are read, in the order of their numbers; with none, the whole image (D76).
    const byAreas = source.kind === 'image' && areas.length > 0 && imageSize !== null;
    const unit = byAreas ? 'area' : 'page';
    setError(null);
    setNotice(null);
    setRunning(true);
    setProgress({ stage: 'preparing', fraction: null, pageIndex: 1, pageCount: byAreas ? areas.length : 1, pageNumber: null, ...(byAreas ? { unit } : {}) });

    const job: OcrJob = {
      source:
        source.kind === 'image'
          ? {
              kind: 'image',
              file: source.file,
              ...(byAreas ? { areas: areas.map(({ x, y, width, height }) => ({ x, y, width, height })), imageSize: imageSize ?? undefined } : {}),
            }
          : { kind: 'pdf', bytes: source.bytes, pages: range?.pages ?? [] },
      language,
      mode,
      preprocess,
      ocrEveryPage,
    };
    const outcome = await engine.run(job, setProgress);
    if (seq !== runSeq.current) return; // a newer run or a reset took over

    setRunning(false);
    setProgress(null);
    const isPdf = source.kind === 'pdf';
    const kept = outcome.pages.length;
    if (kept > 0) {
      setResult({ pages: outcome.pages, unit, mode, notes: outcome.notes, fileName: outputFileName(source.file.name) });
      // Area blocks are joined with one blank line, in the order of the areas, with no headers; so are the blocks Copy and Download give.
      setText(buildOutput(outcome.pages, isPdf));
    }

    if (outcome.status === 'error' && outcome.error) {
      setError(kept > 0 ? `${outcome.error.message} The ${kept} ${noun(unit, kept)} read before that ${kept === 1 ? 'is' : 'are'} kept below.` : outcome.error.message);
    } else if (outcome.status === 'cancelled') {
      setNotice(kept > 0 ? `Cancelled. The ${kept} ${noun(unit, kept)} finished before that ${kept === 1 ? 'is' : 'are'} kept below.` : 'Cancelled. Nothing was changed.');
    } else if (outcome.status === 'done' && summarize(outcome.pages).words === 0) {
      setNotice(
        byAreas
          ? 'No text was found in the areas. Try drawing them a little larger around the text, turning Invert on or off, enlarging with Upscale, or choosing the other language, then read again.'
          : 'No text was found. Try turning Invert on or off, enlarging with Upscale, or choosing the other language, then read it again.',
      );
    }
  }

  function handleCancel() {
    engine.cancel();
  }

  function handleReset() {
    runSeq.current += 1;
    engine.cancel();
    clearSource();
    clearResult();
    setRunning(false);
    setProgress(null);
    setError(null);
    setNotice(null);
    setLanguage(DEFAULT_LANGUAGE);
    setMode(DEFAULT_MODE);
    setPreprocess(DEFAULT_PREPROCESS);
    setOcrEveryPage(false);
    setCodeLanguage('plain');
  }

  const canRun = source !== null && !loadingSource && !running && !range?.error && (range === null || range.pages.length > 0);
  const percent = Math.round(overall * 100);
  // With areas drawn the button says what it will read, so nobody expects the whole image.
  const areaCount = source?.kind === 'image' ? areas.length : 0;
  const readLabel =
    areaCount > 0 ? `Read ${areaCount} ${noun('area', areaCount)}${result ? ' again' : ''}` : result ? 'Read again' : 'Read text';

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          <span>
            Your files stay on this device. The OCR engine and language data load from this site only (about 5 MB the first time, then cached). You can also paste a screenshot
            with Ctrl+V.
          </span>
        </div>

        <OptionsBar>
          <SelectOption label="Language" value={language} options={OCR_LANGUAGE_OPTIONS} onValueChange={setLanguage} disabled={running} triggerClassName="w-52" />
          <SelectOption label="Read as" value={mode} options={OCR_MODE_OPTIONS} onValueChange={setMode} disabled={running} triggerClassName="w-28" />
          {source?.kind === 'pdf' && (
            <ToggleOption
              label="OCR every page"
              checked={ocrEveryPage}
              onCheckedChange={setOcrEveryPage}
              disabled={running}
              hint="Read every page as an image, even pages that already contain text"
            />
          )}
        </OptionsBar>
        <p className="-mt-3 text-xs text-muted-foreground">
          {mode === 'code'
            ? 'Code mode keeps indentation and line breaks, never “corrects” identifiers, and straightens curly quotes.'
            : 'Text mode reads prose in paragraphs and uses a dictionary to fix doubtful words.'}
        </p>

        <details className="group rounded-lg border bg-card">
          <summary className="cursor-pointer rounded-lg px-4 py-2.5 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">Image preparation</summary>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t px-4 py-3">
            <ToggleOption label="Grayscale" checked={preprocess.grayscale} onCheckedChange={(grayscale) => updatePreprocess({ grayscale })} disabled={running} />
            <ToggleOption label="Boost contrast" checked={preprocess.contrast} onCheckedChange={(contrast) => updatePreprocess({ contrast })} disabled={running} />
            <SelectOption label="Invert light-on-dark" value={preprocess.invert} options={INVERT_OPTIONS} onValueChange={(invert) => updatePreprocess({ invert })} disabled={running} triggerClassName="w-28" />
            <SelectOption label="Upscale" value={preprocess.upscale} options={UPSCALE_OPTIONS} onValueChange={(upscale) => updatePreprocess({ upscale })} disabled={running} triggerClassName="w-24" />
          </div>
        </details>

        {!source ? (
          <FileDropzone
            accept={ACCEPTED_TYPES}
            maxSizeBytes={MAX_PDF_BYTES}
            disabled={loadingSource}
            onFilesSelected={(files) => {
              const [file] = files;
              if (file) void loadFile(file);
            }}
            onFilesRejected={(rejections) => setError(rejections.map((rejection) => fileProblem(rejection.file) ?? rejection.message).join(' '))}
            label={loadingSource ? 'Reading the file…' : 'Drop an image or PDF here, or click to browse'}
            hint="PNG, JPEG, WebP, BMP, GIF or PDF"
          />
        ) : (
          <section className="flex flex-col gap-4 rounded-lg border bg-card p-4" aria-label="Selected file">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p className="truncate text-sm font-semibold">{source.file.name}</p>
                <Badge variant="secondary">
                  {source.kind === 'image'
                    ? `${formatNumber(source.width)} × ${formatNumber(source.height)} px`
                    : `${formatNumber(source.pageCount)} ${source.pageCount === 1 ? 'page' : 'pages'}`}{' '}
                  · {formatBytes(source.file.size)}
                </Badge>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={clearSource} disabled={running}>
                <Trash2 aria-hidden />
                Remove
              </Button>
            </div>

            {source.kind === 'image' ? (
              <AreaEditor
                key={source.previewUrl}
                src={source.previewUrl}
                imageSize={imageSize}
                areas={areas}
                disabled={running}
                onAreasChange={setAreas}
                onImageLoad={setImageSize}
                onImageError={() => {
                  clearSource();
                  setError(`${source.file.name} could not be decoded as an image. It may be damaged.`);
                }}
              />
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={rangeId} className="text-sm">
                    Pages to read
                  </Label>
                  <Input
                    id={rangeId}
                    value={rangeExpr}
                    onChange={(event) => setRangeExpr(event.target.value)}
                    disabled={running}
                    placeholder={source.pageCount > MAX_PAGES_PER_RUN ? `e.g. 1-${MAX_PAGES_PER_RUN}` : 'All pages, or e.g. 1-3, 5'}
                    aria-invalid={range?.error ? true : undefined}
                    aria-describedby={`${rangeId}-help`}
                    className="max-w-sm"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p id={`${rangeId}-help`} className={cn('text-xs', range?.error ? 'text-destructive' : 'text-muted-foreground')} role={range?.error ? 'alert' : undefined}>
                    {range?.error ??
                      `${formatNumber(range?.pages.length ?? 0)} of ${formatNumber(source.pageCount)} pages selected. One run reads up to ${MAX_PAGES_PER_RUN}. Pages with embedded text are copied, not scanned, unless “OCR every page” is on.`}
                  </p>
                </div>

                <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2" aria-label="Page thumbnails">
                  {Array.from({ length: Math.min(source.pageCount, thumbLimit) }, (_, index) => index + 1).map((page) => (
                    <li key={page} className={cn('flex flex-col items-center gap-1 rounded-md border p-1.5 text-xs', selectedPages.has(page) ? 'border-ring ring-2 ring-ring/40' : 'opacity-60')}>
                      {thumbs[page] ? (
                        <img src={thumbs[page]} alt={`Page ${page}`} className="h-24 w-full rounded-sm bg-white object-contain" />
                      ) : (
                        <div className="flex h-24 w-full items-center justify-center rounded-sm bg-muted" aria-hidden>
                          {thumbsLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                        </div>
                      )}
                      <span className="tabular-nums text-muted-foreground">{page}</span>
                    </li>
                  ))}
                </ul>
                {source.pageCount > thumbLimit && (
                  <Button type="button" variant="outline" size="sm" className="self-start" onClick={loadMoreThumbs} disabled={thumbsLoading}>
                    Show more pages ({formatNumber(source.pageCount - thumbLimit)} left)
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">Drawing areas to read only part of a file works on images. A PDF is read page by page.</p>
              </>
            )}
          </section>
        )}

        {error && (
          <Banner tone="error">
            <p>{error}</p>
          </Banner>
        )}
        {notice && !error && (
          <Banner tone="warning">
            <p>{notice}</p>
          </Banner>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <Button type="button" variant="outline" onClick={handleCancel}>
              <Square aria-hidden />
              Cancel
            </Button>
          ) : (
            <Button type="button" onClick={() => void handleRun()} disabled={!canRun}>
              <ScanText aria-hidden />
              {readLabel}
            </Button>
          )}
        </div>

        {running && progress && (
          <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <p role="status" aria-live="polite" className="flex min-w-0 items-center gap-2">
                <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
                <span className="truncate">{describeProgress(progress)}</span>
              </p>
              <span className="text-xs tabular-nums text-muted-foreground">{percent}%</span>
            </div>
            <div role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
            </div>
          </div>
        )}

        {result && (
          <section className="flex flex-col gap-3" aria-label="Result">
            {result.mode === 'code' ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <SelectOption label="Highlight as" value={codeLanguage} options={CODE_LANGUAGE_OPTIONS} onValueChange={setCodeLanguage} triggerClassName="w-36" />
                </div>
                <CodeEditor
                  label="Recognised code"
                  value={text}
                  onChange={setText}
                  language={codeLanguage}
                  copyable
                  downloadFileName={result.fileName}
                  minHeightClassName="min-h-72"
                  placeholder="Nothing was recognised."
                />
              </>
            ) : (
              <CodeTextarea label="Recognised text" value={text} onChange={setText} copyable downloadFileName={result.fileName} minHeightClassName="min-h-72" placeholder="Nothing was recognised." />
            )}

            {summary && (
              <div className="flex flex-col gap-2 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-2">
                  {summary.confidence !== null && (
                    <Badge variant="secondary" title="Average confidence of the words Tesseract read. Lower means more checking is needed.">
                      Confidence {Math.round(summary.confidence)}%
                    </Badge>
                  )}
                  <Badge variant="secondary">{formatNumber(summary.words)} words</Badge>
                  <Badge variant="secondary">{formatNumber(summary.lines)} lines</Badge>
                  {result.unit === 'area' ? (
                    <Badge variant="secondary">
                      {formatNumber(result.pages.length)} {noun('area', result.pages.length)} read
                    </Badge>
                  ) : result.pages.length > 1 || summary.textLayerPages > 0 ? (
                    <Badge variant="secondary">
                      {formatNumber(summary.ocrPages)} read by OCR · {formatNumber(summary.textLayerPages)} copied from text
                    </Badge>
                  ) : null}
                </div>
                {result.unit === 'area' && (
                  <ol aria-label="What each area read" className="flex flex-col gap-0.5">
                    {result.pages.map((page) => (
                      <li key={page.pageNumber}>
                        <span className="font-medium text-foreground">Area {page.pageNumber}</span>: {describeAreaResult(page)}
                      </li>
                    ))}
                  </ol>
                )}
                {summary.lowConfidencePages.length > 0 && (
                  <p className="text-warning" role="status">
                    Low confidence on {noun(result.unit, summary.lowConfidencePages.length)} {summary.lowConfidencePages.join(', ')}: check{' '}
                    {summary.lowConfidencePages.length === 1 ? 'it' : 'them'} against the original.
                  </p>
                )}
                {result.notes.length > 0 && <p>Image preparation: {result.notes.join(', ')}.</p>}
              </div>
            )}
          </section>
        )}
      </div>
    </ToolPageShell>
  );
}
