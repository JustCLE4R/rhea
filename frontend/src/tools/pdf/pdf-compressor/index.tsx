import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  Loader2,
  Minimize2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { renderSinglePdfPage, revokePreviewUrls } from '@/lib/pdf-thumbnails';
import { cn } from '@/lib/utils';
import { browserImageCodec } from './codec';
import { compressKeepText } from './keep-text';
import {
  DEFAULT_PRESET,
  DPI_RANGE,
  MAX_PAGES_AS_IMAGES,
  MAX_PDF_FILE_BYTES,
  PRESETS,
  PRESET_LABELS,
  QUALITY_RANGE,
  checkInputFile,
  clampSettings,
  compressedFileName,
  computeSavings,
  describeLoadError,
  describeSkips,
  formatPercent,
  matchingPreset,
  totalSkipped,
  type CompressMode,
  type PresetId,
  type QualitySettings,
  type SkipCounts,
} from './logic';
import { toolMeta } from './meta';
import { compressPagesAsImages } from './pages-as-images';

interface SourcePdf {
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface Finished {
  mode: CompressMode;
  bytes: Uint8Array<ArrayBuffer>;
  originalSize: number;
  newSize: number;
  imagesFound: number;
  imagesChanged: number;
  skipped: SkipCounts;
  metadataRemoved: boolean;
  reducedPages: number;
  /** False when the result is not smaller: no download is offered. */
  smaller: boolean;
}

interface Progress {
  done: number;
  total: number;
}

const PRESET_IDS: readonly PresetId[] = ['small', 'balanced', 'high'];

export default function PdfCompressorTool() {
  const ids = useId();
  const abortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const [source, setSource] = useState<SourcePdf | null>(null);
  const [mode, setMode] = useState<CompressMode>('keep-text');
  const [settings, setSettings] = useState<QualitySettings>(PRESETS[DEFAULT_PRESET]);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [removeMetadata, setRemoveMetadata] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [previewPage, setPreviewPage] = useState(1);
  const [previewUrls, setPreviewUrls] = useState<{ before: string; after: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      abortRef.current?.abort();
      previewAbortRef.current?.abort();
      revokePreviewUrls(urls);
      urls.clear();
    };
  }, []);

  function clearPreview() {
    previewAbortRef.current?.abort();
    revokePreviewUrls(previewUrlsRef.current);
    previewUrlsRef.current.clear();
    setPreviewUrls(null);
    setPreviewBusy(false);
    setPreviewError(null);
  }

  function clearResult() {
    clearPreview();
    setFinished(null);
    setStatus(null);
  }

  async function showPreview(original: Uint8Array, compressed: Uint8Array, page: number) {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    revokePreviewUrls(previewUrlsRef.current);
    previewUrlsRef.current.clear();
    setPreviewUrls(null);
    setPreviewError(null);
    setPreviewBusy(true);

    const [before, after] = [
      await renderSinglePdfPage(original, page, { maxDimensionPx: 640, signal: controller.signal }),
      await renderSinglePdfPage(compressed, page, {
        maxDimensionPx: 640,
        signal: controller.signal,
      }),
    ];
    if (controller.signal.aborted) {
      for (const r of [before, after]) if (r.preview) URL.revokeObjectURL(r.preview.objectUrl);
      return;
    }
    setPreviewBusy(false);
    if (!before.preview || !after.preview) {
      for (const r of [before, after]) if (r.preview) URL.revokeObjectURL(r.preview.objectUrl);
      setPreviewError(before.error ?? after.error ?? 'This page could not be previewed.');
      return;
    }
    previewUrlsRef.current.add(before.preview.objectUrl);
    previewUrlsRef.current.add(after.preview.objectUrl);
    setPreviewUrls({ before: before.preview.objectUrl, after: after.preview.objectUrl });
  }

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    abortRef.current?.abort();
    clearResult();
    setError(null);
    setInspecting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const problem = checkInputFile(file.name, bytes);
      if (problem) {
        setSource(null);
        setError(problem);
        return;
      }
      try {
        const { PDFDocument } = await import('pdf-lib');
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        const pageCount = doc.getPageCount();
        if (pageCount < 1) {
          setSource(null);
          setError(`${file.name} has no pages.`);
          return;
        }
        setSource({ name: file.name, size: bytes.byteLength, pageCount, bytes });
        setPreviewPage(1);
      } catch (err) {
        setSource(null);
        setError(describeLoadError(err, file.name));
      }
    } catch {
      setSource(null);
      setError(`${file.name} could not be read.`);
    } finally {
      setInspecting(false);
    }
  }

  async function handleCompress() {
    if (!source) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    clearResult();
    setError(null);
    setRunning(true);
    setProgress({ done: 0, total: 0 });

    const onProgress = (done: number, total: number) => setProgress({ done, total });
    let next: Finished | null = null;
    let failure: string | null;
    let cancelled: boolean;

    if (mode === 'keep-text') {
      const out = await compressKeepText(source.bytes, source.name, {
        settings,
        removeMetadata,
        codec: browserImageCodec,
        signal: controller.signal,
        onProgress,
      });
      cancelled = out.cancelled;
      failure = out.error;
      if (out.bytes) {
        const savings = computeSavings(source.size, out.bytes.byteLength);
        next = {
          mode,
          bytes: out.bytes,
          originalSize: source.size,
          newSize: out.bytes.byteLength,
          imagesFound: out.imagesFound,
          imagesChanged: out.imagesChanged,
          skipped: out.skipped,
          metadataRemoved: out.metadataRemoved,
          reducedPages: 0,
          smaller: savings.smaller,
        };
      }
    } else {
      const out = await compressPagesAsImages(source.bytes, source.name, {
        settings,
        signal: controller.signal,
        onProgress,
      });
      cancelled = out.cancelled;
      failure = out.error;
      if (out.bytes) {
        const savings = computeSavings(source.size, out.bytes.byteLength);
        next = {
          mode,
          bytes: out.bytes,
          originalSize: source.size,
          newSize: out.bytes.byteLength,
          imagesFound: 0,
          imagesChanged: 0,
          skipped: {},
          metadataRemoved: false,
          reducedPages: out.reducedPages,
          smaller: savings.smaller,
        };
      }
    }

    if (abortRef.current !== controller) return; // a newer run or a reset took over
    setRunning(false);
    setProgress(null);

    if (cancelled) {
      setStatus('Cancelled. Your file is unchanged.');
      return;
    }
    if (failure || !next) {
      setError(failure ?? 'Compression did not produce a file.');
      return;
    }
    setFinished(next);
    if (next.smaller) {
      const page = Math.min(previewPage, source.pageCount);
      void showPreview(source.bytes, next.bytes, page);
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  function handleDownload() {
    if (!source || !finished?.smaller) return;
    downloadBlob(new Blob([finished.bytes], { type: 'application/pdf' }), compressedFileName(source.name));
  }

  function handlePreviewPage(raw: string) {
    if (!source) return;
    const n = Math.min(source.pageCount, Math.max(1, Math.round(Number(raw)) || 1));
    setPreviewPage(n);
    if (finished?.smaller) void showPreview(source.bytes, finished.bytes, n);
  }

  function handleReset() {
    abortRef.current?.abort();
    clearResult();
    setSource(null);
    setMode('keep-text');
    setSettings(PRESETS[DEFAULT_PRESET]);
    setAdvancedOpen(false);
    setRemoveMetadata(false);
    setRunning(false);
    setProgress(null);
    setError(null);
    setPreviewPage(1);
  }

  const activePreset = matchingPreset(settings);
  const pagesTooMany = mode === 'pages-as-images' && source && source.pageCount > MAX_PAGES_AS_IMAGES;
  const savings = finished ? computeSavings(finished.originalSize, finished.newSize) : null;
  const unchanged = finished
    ? finished.imagesFound - finished.imagesChanged - totalSkipped(finished.skipped)
    : 0;
  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const unit = mode === 'keep-text' ? 'image' : 'page';

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Compressed on your device. The file is never uploaded, and nothing leaves this page.
            Works on one PDF of up to 50 MiB.
          </span>
        </div>

        {!source ? (
          <FileDropzone
            accept="application/pdf,.pdf"
            maxSizeBytes={MAX_PDF_FILE_BYTES}
            disabled={inspecting}
            onFilesSelected={(selected) => void handleFileSelected(selected)}
            onFilesRejected={(rejections) => setError(rejections.map((r) => r.message).join(' · '))}
            label="Drop a PDF file here or click to browse"
            hint="One PDF, up to 50 MiB"
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold">{source.name}</p>
              <Badge variant="secondary">
                {formatNumber(source.pageCount)} {source.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                {formatBytes(source.size)}
              </Badge>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={running} onClick={handleReset}>
              <Trash2 aria-hidden />
              Remove PDF
            </Button>
          </div>
        )}

        {inspecting && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Checking the PDF…</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error}
          </div>
        )}

        {source && (
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <div className="flex flex-col gap-2">
              <Label id={`${ids}-mode`}>What to do</Label>
              <Tabs
                value={mode}
                onValueChange={(v) => {
                  setMode(v === 'pages-as-images' ? 'pages-as-images' : 'keep-text');
                  clearResult();
                }}
              >
                <TabsList aria-labelledby={`${ids}-mode`}>
                  <TabsTrigger value="keep-text" disabled={running}>
                    Keep text
                  </TabsTrigger>
                  <TabsTrigger value="pages-as-images" disabled={running}>
                    Pages as images
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {mode === 'keep-text' ? (
                <p className="text-xs text-muted-foreground">
                  Shrinks the pictures inside the PDF and repacks it. Text, links, bookmarks and form
                  fields stay as they are. A picture is replaced only when the new one is smaller.
                </p>
              ) : (
                <div
                  role="note"
                  className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  <span>
                    Every page becomes a picture. The file can be much smaller, but its text will no
                    longer be selectable or searchable, and links, bookmarks and forms are lost. Up to{' '}
                    {MAX_PAGES_AS_IMAGES} pages.
                  </span>
                </div>
              )}
              {pagesTooMany && (
                <p role="alert" className="text-xs text-destructive">
                  This PDF has {formatNumber(source.pageCount)} pages, over the {MAX_PAGES_AS_IMAGES}{' '}
                  that Pages as images can take. Use Keep text.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label id={`${ids}-preset`}>Quality</Label>
              <div role="group" aria-labelledby={`${ids}-preset`} className="flex flex-wrap gap-2">
                {PRESET_IDS.map((id) => (
                  <Button
                    key={id}
                    type="button"
                    size="sm"
                    variant={activePreset === id ? 'default' : 'outline'}
                    aria-pressed={activePreset === id}
                    disabled={running}
                    onClick={() => {
                      setSettings(PRESETS[id]);
                      clearResult();
                    }}
                  >
                    {PRESET_LABELS[id]}
                  </Button>
                ))}
                {activePreset === null && <Badge variant="secondary">Custom</Badge>}
              </div>
              <p className="text-xs text-muted-foreground">
                {settings.dpi} dpi, JPEG quality {settings.quality}%.
              </p>

              <button
                type="button"
                className="flex w-fit items-center gap-1 rounded text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                aria-expanded={advancedOpen}
                aria-controls={`${ids}-advanced`}
                onClick={() => setAdvancedOpen((o) => !o)}
              >
                <ChevronDown
                  className={cn('size-3.5 transition-transform', advancedOpen && 'rotate-180')}
                  aria-hidden
                />
                Advanced
              </button>
              {advancedOpen && (
                <div id={`${ids}-advanced`} className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={`${ids}-dpi`}>Resolution</Label>
                      <Input
                        aria-label="Resolution in dpi"
                        type="number"
                        className="h-8 w-20"
                        min={DPI_RANGE.min}
                        max={DPI_RANGE.max}
                        disabled={running}
                        value={settings.dpi}
                        onChange={(e) => {
                          setSettings(clampSettings({ ...settings, dpi: Number(e.target.value) }));
                          clearResult();
                        }}
                      />
                    </div>
                    <Slider
                      id={`${ids}-dpi`}
                      min={DPI_RANGE.min}
                      max={DPI_RANGE.max}
                      step={10}
                      disabled={running}
                      value={[settings.dpi]}
                      onValueChange={([v]) => {
                        if (v !== undefined) {
                          setSettings(clampSettings({ ...settings, dpi: v }));
                          clearResult();
                        }
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      {DPI_RANGE.min}–{DPI_RANGE.max} dpi. Lower is smaller and softer.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={`${ids}-quality`}>JPEG quality</Label>
                      <Input
                        aria-label="JPEG quality in percent"
                        type="number"
                        className="h-8 w-20"
                        min={QUALITY_RANGE.min}
                        max={QUALITY_RANGE.max}
                        disabled={running}
                        value={settings.quality}
                        onChange={(e) => {
                          setSettings(clampSettings({ ...settings, quality: Number(e.target.value) }));
                          clearResult();
                        }}
                      />
                    </div>
                    <Slider
                      id={`${ids}-quality`}
                      min={QUALITY_RANGE.min}
                      max={QUALITY_RANGE.max}
                      step={5}
                      disabled={running}
                      value={[settings.quality]}
                      onValueChange={([v]) => {
                        if (v !== undefined) {
                          setSettings(clampSettings({ ...settings, quality: v }));
                          clearResult();
                        }
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      {QUALITY_RANGE.min}–{QUALITY_RANGE.max}%. Lower is smaller and blockier.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              {mode === 'keep-text' ? (
                <ToggleOption
                  label="Remove metadata"
                  hint="Drops title, author, creator and the XMP block"
                  checked={removeMetadata}
                  disabled={running}
                  onCheckedChange={(v) => {
                    setRemoveMetadata(v);
                    clearResult();
                  }}
                />
              ) : (
                <span />
              )}
              {running ? (
                <Button type="button" variant="outline" onClick={handleCancel}>
                  <X aria-hidden />
                  Cancel
                </Button>
              ) : (
                <Button type="button" disabled={Boolean(pagesTooMany)} onClick={() => void handleCompress()}>
                  <Minimize2 aria-hidden />
                  Compress
                </Button>
              )}
            </div>

            {running && progress && (
              <div role="status" className="flex flex-col gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
                  <span>
                    {progress.total === 0
                      ? 'Reading the PDF…'
                      : progress.done >= progress.total
                        ? 'Saving the new file…'
                        : `Working on ${unit} ${formatNumber(progress.done + 1)} of ${formatNumber(progress.total)}…`}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Compression progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}

            {status && !running && (
              <p role="status" className="text-sm text-muted-foreground">
                {status}
              </p>
            )}
          </div>
        )}

        {source && finished && savings && (
          <section aria-label="Result" className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            {finished.smaller ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="size-5 text-success" aria-hidden />
                  <p className="text-sm font-semibold">
                    {formatBytes(finished.originalSize)} → {formatBytes(finished.newSize)}{' '}
                    <span className="text-success">
                      (saved {formatBytes(savings.savedBytes)}, {formatPercent(savings.percent)})
                    </span>
                  </p>
                </div>
                <Button type="button" onClick={handleDownload}>
                  <Download aria-hidden />
                  Download {compressedFileName(source.name)}
                </Button>
              </div>
            ) : (
              <div role="status" className="flex flex-col gap-1">
                <p className="text-sm font-semibold">This PDF is already compact.</p>
                <p className="text-sm text-muted-foreground">
                  The result would be {formatBytes(finished.newSize)}, not smaller than the original{' '}
                  {formatBytes(finished.originalSize)}, so there is nothing to download. Try a lower
                  preset
                  {finished.mode === 'keep-text' ? ' or Pages as images' : ''}.
                </p>
              </div>
            )}

            {finished.mode === 'keep-text' ? (
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Images found</dt>
                  <dd>{formatNumber(finished.imagesFound)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Images changed</dt>
                  <dd>{formatNumber(finished.imagesChanged)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Images skipped</dt>
                  <dd>{formatNumber(totalSkipped(finished.skipped))}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Already as small as it gets</dt>
                  <dd>{formatNumber(Math.max(0, unchanged))}</dd>
                </div>
                {totalSkipped(finished.skipped) > 0 && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Left untouched so the pages look the same: {describeSkips(finished.skipped)}.
                  </p>
                )}
                {finished.imagesFound === 0 && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    This PDF has no pictures to shrink, so only repacking could save space.
                  </p>
                )}
                {finished.metadataRemoved && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">Metadata removed.</p>
                )}
              </dl>
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                <p className="flex items-start gap-2 text-foreground">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  <span>
                    The text in this file is no longer selectable or searchable, and links, bookmarks
                    and forms are gone. Keep your original if you need them.
                  </span>
                </p>
                {finished.reducedPages > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(finished.reducedPages)} very large{' '}
                    {finished.reducedPages === 1 ? 'page was' : 'pages were'} drawn below{' '}
                    {settings.dpi} dpi to stay inside the browser's limits.
                  </p>
                )}
              </div>
            )}

            {finished.smaller && (
              <div className="flex flex-col gap-3 border-t pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Label htmlFor={`${ids}-page`}>Compare page</Label>
                  <Input
                    id={`${ids}-page`}
                    type="number"
                    className="h-8 w-20"
                    min={1}
                    max={source.pageCount}
                    value={previewPage}
                    onChange={(e) => handlePreviewPage(e.target.value)}
                  />
                  <span className="text-xs text-muted-foreground">of {formatNumber(source.pageCount)}</span>
                  {previewBusy && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      Drawing the page…
                    </span>
                  )}
                </div>
                {previewError && (
                  <p role="alert" className="text-xs text-destructive">
                    {previewError}
                  </p>
                )}
                {previewUrls && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <figure className="flex flex-col gap-1.5">
                      <img
                        src={previewUrls.before}
                        alt={`Page ${previewPage} before compression`}
                        className="w-full rounded-md border bg-white"
                      />
                      <figcaption className="text-center text-xs text-muted-foreground">
                        Before · {formatBytes(finished.originalSize)}
                      </figcaption>
                    </figure>
                    <figure className="flex flex-col gap-1.5">
                      <img
                        src={previewUrls.after}
                        alt={`Page ${previewPage} after compression`}
                        className="w-full rounded-md border bg-white"
                      />
                      <figcaption className="text-center text-xs text-muted-foreground">
                        After · {formatBytes(finished.newSize)}
                      </figcaption>
                    </figure>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </ToolPageShell>
  );
}
