import { Check, Download, FileArchive, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import {
  DEFAULT_THUMBNAIL_MAX_PAGES,
  renderPdfThumbnails,
  revokePreviewUrls,
} from '@/lib/pdf-thumbnails';
import { cn } from '@/lib/utils';
import {
  MAX_PDF_FILE_BYTES,
  buildPageChunks,
  extractPdfPages,
  inspectPdfPageCount,
  parsePageRangeExpression,
  splitPdfToZip,
  stripPdfExtension,
  togglePageInSelection,
} from './logic';
import { toolMeta } from './meta';

type SplitChunkMode = 'single' | 'chunks';

const CHUNK_MODE_OPTIONS: readonly { value: SplitChunkMode; label: string }[] = [
  { value: 'single', label: 'Every page (1 page/PDF)' },
  { value: 'chunks', label: 'Fixed N-page chunks' },
];

interface LoadedPdfState {
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

export default function PdfSplitterTool() {
  const rangeInputId = useId();
  const chunkSizeId = useId();
  const activeUrlsRef = useRef<Set<string>>(new Set());
  const thumbAbortRef = useRef<AbortController | null>(null);

  const [source, setSource] = useState<LoadedPdfState | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [thumbLimit, setThumbLimit] = useState(DEFAULT_THUMBNAIL_MAX_PAGES);
  const [isRenderingThumbs, setIsRenderingThumbs] = useState(false);

  const [mode, setMode] = useState<'extract' | 'split'>('extract');
  const [rangeExpr, setRangeExpr] = useState('');
  const [deduplicate, setDeduplicate] = useState(true);
  const [chunkMode, setChunkMode] = useState<SplitChunkMode>('single');
  const [chunkSizeInput, setChunkSizeInput] = useState('2');

  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      thumbAbortRef.current?.abort();
      revokePreviewUrls(urls);
      urls.clear();
    };
  }, []);

  function clearThumbnails() {
    thumbAbortRef.current?.abort();
    revokePreviewUrls(activeUrlsRef.current);
    activeUrlsRef.current.clear();
    setThumbnails({});
    setIsRenderingThumbs(false);
  }

  function startThumbnailStream(bytes: Uint8Array, pageNums: readonly number[]) {
    thumbAbortRef.current?.abort();
    const controller = new AbortController();
    thumbAbortRef.current = controller;
    setIsRenderingThumbs(true);

    void renderPdfThumbnails({
      pdfBytes: bytes,
      pageNumbers: pageNums,
      maxDimensionPx: 260,
      signal: controller.signal,
      onPageRendered: (item) => {
        activeUrlsRef.current.add(item.objectUrl);
        setThumbnails((prev) => ({ ...prev, [item.pageNumber]: item.objectUrl }));
      },
    }).finally(() => {
      if (!controller.signal.aborted) {
        setIsRenderingThumbs(false);
      }
    });
  }

  const parsedRange = useMemo(() => {
    if (!source) return { pages: [] as number[], error: null };
    return parsePageRangeExpression(rangeExpr, source.pageCount, { deduplicate });
  }, [source, rangeExpr, deduplicate]);

  // First-seen 1-based output order for selected pages in Extract mode
  const extractOrderByPage = useMemo(() => {
    const map = new Map<number, number>();
    parsedRange.pages.forEach((p, idx) => {
      if (!map.has(p)) map.set(p, idx + 1);
    });
    return map;
  }, [parsedRange.pages]);

  const chunkPreview = useMemo(() => {
    if (!source) return { chunks: [], error: null };
    const perChunk = chunkMode === 'single' ? 1 : Number(chunkSizeInput);
    if (!Number.isInteger(perChunk) || perChunk < 1) {
      return { chunks: [], error: 'Chunk size must be a whole number of at least 1 page.' };
    }
    return buildPageChunks(source.pageCount, perChunk);
  }, [source, chunkMode, chunkSizeInput]);

  // Map 1-based page -> 1-based output chunk number in Split mode
  const chunkIndexByPage = useMemo(() => {
    const map = new Map<number, number>();
    chunkPreview.chunks.forEach((ch, idx) => {
      for (const p of ch.pages) {
        map.set(p, idx + 1);
      }
    });
    return map;
  }, [chunkPreview.chunks]);

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    clearThumbnails();
    setError(null);
    setStatusMsg(null);
    setIsLoadingFile(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspected = await inspectPdfPageCount(bytes);
      if (inspected.error) {
        setSource(null);
        setError(`${file.name}: ${inspected.error}`);
      } else {
        setSource({
          name: file.name,
          size: file.size,
          pageCount: inspected.pageCount,
          bytes,
        });
        setRangeExpr(inspected.pageCount > 1 ? `1-${Math.min(3, inspected.pageCount)}` : '1');
        setThumbLimit(DEFAULT_THUMBNAIL_MAX_PAGES);
        const countToRender = Math.min(inspected.pageCount, DEFAULT_THUMBNAIL_MAX_PAGES);
        startThumbnailStream(
          bytes,
          Array.from({ length: countToRender }, (_, i) => i + 1),
        );
      }
    } catch {
      setError(`${file.name}: Unable to read PDF file.`);
    } finally {
      setIsLoadingFile(false);
    }
  }

  function handleLoadMoreThumbnails() {
    if (!source) return;
    const nextLimit = Math.min(source.pageCount, thumbLimit + DEFAULT_THUMBNAIL_MAX_PAGES);
    const missing: number[] = [];
    for (let p = thumbLimit + 1; p <= nextLimit; p++) {
      if (!thumbnails[p]) missing.push(p);
    }
    setThumbLimit(nextLimit);
    if (missing.length > 0) {
      startThumbnailStream(source.bytes, missing);
    }
  }

  function handleTogglePageClick(pageNumber: number) {
    if (!source || mode !== 'extract') return;
    const nextExpr = togglePageInSelection(parsedRange.pages, pageNumber, source.pageCount);
    setRangeExpr(nextExpr);
    setStatusMsg(null);
  }

  async function handleExtract() {
    if (!source || parsedRange.error || parsedRange.pages.length === 0) return;
    setError(null);
    setStatusMsg(null);
    setIsWorking(true);

    const result = await extractPdfPages(source.bytes, parsedRange.pages);
    setIsWorking(false);

    if (result.error || !result.pdfBytes) {
      setError(result.error ?? 'Failed to extract pages.');
      return;
    }

    const outName = `${stripPdfExtension(source.name)}-extracted.pdf`;
    const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, outName);
    setStatusMsg(
      `Extracted ${formatNumber(result.pageCount)} ${result.pageCount === 1 ? 'page' : 'pages'} (${formatBytes(blob.size)}) as ${outName}.`,
    );
  }

  async function handleSplitZip() {
    if (!source || chunkPreview.error || chunkPreview.chunks.length === 0) return;
    setError(null);
    setStatusMsg(null);
    setIsWorking(true);

    const perChunk = chunkMode === 'single' ? 1 : Number(chunkSizeInput);
    const result = await splitPdfToZip(source.bytes, source.name, perChunk);
    setIsWorking(false);

    if (result.error || !result.zipBytes) {
      setError(result.error ?? 'Failed to split PDF into ZIP.');
      return;
    }

    const outName = `${stripPdfExtension(source.name)}-split.zip`;
    const blob = new Blob([result.zipBytes], { type: 'application/zip' });
    downloadBlob(blob, outName);
    setStatusMsg(
      `Created ${outName} (${formatBytes(blob.size)}) containing ${formatNumber(result.partCount)} PDF ${result.partCount === 1 ? 'file' : 'files'}.`,
    );
  }

  function handleReset() {
    clearThumbnails();
    setSource(null);
    setThumbLimit(DEFAULT_THUMBNAIL_MAX_PAGES);
    setMode('extract');
    setRangeExpr('');
    setDeduplicate(true);
    setChunkMode('single');
    setChunkSizeInput('2');
    setError(null);
    setStatusMsg(null);
  }

  const previewPageNumbers = useMemo(() => {
    if (!source) return [];
    const count = Math.min(source.pageCount, thumbLimit);
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [source, thumbLimit]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — live page previews are rendered in memory and files
            never leave your device. Recommended under ~25–50 MB.
          </span>
        </div>

        {!source ? (
          <FileDropzone
            accept="application/pdf,.pdf"
            maxSizeBytes={MAX_PDF_FILE_BYTES}
            disabled={isLoadingFile}
            onFilesSelected={(selected) => void handleFileSelected(selected)}
            onFilesRejected={(rejections) =>
              setError(rejections.map((r) => r.message).join(' · '))
            }
            label="Drop a PDF file here or click to browse"
            hint="Single PDF document"
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <p className="truncate text-sm font-semibold">{source.name}</p>
              <Badge variant="secondary">
                {formatNumber(source.pageCount)}{' '}
                {source.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(source.size)}
              </Badge>
              {isRenderingThumbs && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  Rendering previews…
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isWorking}
              onClick={handleReset}
            >
              <Trash2 aria-hidden />
              Remove PDF
            </Button>
          </div>
        )}

        {isLoadingFile && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Reading PDF page count…</span>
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
          <>
            <Tabs
              value={mode}
              onValueChange={(v) => {
                if (v === 'extract' || v === 'split') {
                  setMode(v);
                  setStatusMsg(null);
                }
              }}
              className="flex flex-col gap-4"
            >
              <TabsList>
                <TabsTrigger value="extract">Extract Page Range (Single PDF)</TabsTrigger>
                <TabsTrigger value="split">Split All / Chunks (.zip)</TabsTrigger>
              </TabsList>

              <TabsContent value="extract" className="mt-0 flex flex-col gap-4">
                <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={rangeInputId}>
                      Pages to extract (1–{formatNumber(source.pageCount)})
                    </Label>
                    <Input
                      id={rangeInputId}
                      value={rangeExpr}
                      onChange={(e) => {
                        setRangeExpr(e.target.value);
                        setStatusMsg(null);
                      }}
                      aria-invalid={Boolean(parsedRange.error)}
                      placeholder="e.g. 1-3, 5, 8-10 (or click page thumbnails below)"
                    />
                    <p className="text-xs text-muted-foreground">
                      Type page numbers/ranges or click any page thumbnail below to toggle it in or
                      out of the extracted PDF.
                    </p>
                  </div>

                  {parsedRange.error && (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {parsedRange.error}
                    </div>
                  )}

                  <OptionsBar className="justify-between">
                    <div className="flex flex-wrap items-center gap-4">
                      <ToggleOption
                        label="Remove duplicate pages"
                        checked={deduplicate}
                        onCheckedChange={(checked) => {
                          setDeduplicate(checked);
                          setStatusMsg(null);
                        }}
                        hint="Skip pages that appear more than once across overlapping ranges"
                      />
                      {parsedRange.pages.length > 0 && !parsedRange.error && (
                        <span className="text-xs text-muted-foreground" role="status">
                          Selected {formatNumber(parsedRange.pages.length)}{' '}
                          {parsedRange.pages.length === 1 ? 'page' : 'pages'}
                        </span>
                      )}
                    </div>

                    <Button
                      type="button"
                      disabled={
                        isWorking || Boolean(parsedRange.error) || parsedRange.pages.length === 0
                      }
                      onClick={() => void handleExtract()}
                    >
                      {isWorking ? (
                        <>
                          <Loader2 className="animate-spin" aria-hidden />
                          Extracting pages…
                        </>
                      ) : (
                        <>
                          <Download aria-hidden />
                          Extract & download PDF
                        </>
                      )}
                    </Button>
                  </OptionsBar>
                </div>
              </TabsContent>

              <TabsContent value="split" className="mt-0 flex flex-col gap-4">
                <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                  <OptionsBar className="justify-between">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                      <SelectOption
                        label="Split mode"
                        value={chunkMode}
                        options={CHUNK_MODE_OPTIONS}
                        onValueChange={(next) => {
                          setChunkMode(next);
                          setStatusMsg(null);
                        }}
                        triggerClassName="w-52"
                      />

                      <div className="flex items-center gap-2">
                        <Label htmlFor={chunkSizeId} className="text-sm text-muted-foreground">
                          Pages per PDF
                        </Label>
                        <Input
                          id={chunkSizeId}
                          type="number"
                          min={1}
                          max={source.pageCount}
                          disabled={chunkMode === 'single'}
                          value={chunkMode === 'single' ? '1' : chunkSizeInput}
                          onChange={(e) => {
                            setChunkSizeInput(e.target.value);
                            setStatusMsg(null);
                          }}
                          className="h-8 w-24"
                        />
                      </div>
                    </div>

                    <Button
                      type="button"
                      disabled={
                        isWorking ||
                        Boolean(chunkPreview.error) ||
                        chunkPreview.chunks.length === 0
                      }
                      onClick={() => void handleSplitZip()}
                    >
                      {isWorking ? (
                        <>
                          <Loader2 className="animate-spin" aria-hidden />
                          Splitting & packaging ZIP…
                        </>
                      ) : (
                        <>
                          <FileArchive aria-hidden />
                          Split & download ZIP
                        </>
                      )}
                    </Button>
                  </OptionsBar>

                  {chunkPreview.error ? (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {chunkPreview.error}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground" role="status">
                      Will generate{' '}
                      <strong className="font-medium text-foreground">
                        {formatNumber(chunkPreview.chunks.length)}
                      </strong>{' '}
                      PDF {chunkPreview.chunks.length === 1 ? 'file' : 'files'} inside a single{' '}
                      <code className="font-mono">.zip</code> archive — see each page’s assigned
                      output file below.
                    </p>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            {/* LIVE INTERACTIVE PAGE PREVIEW GRID */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Live Document Pages Preview</h2>
                  <p className="text-xs text-muted-foreground">
                    {mode === 'extract'
                      ? 'Highlighted pages will be extracted — click any page to include or exclude it.'
                      : 'Badges indicate which split PDF file in the ZIP will contain each page.'}
                  </p>
                </div>

                {mode === 'extract' && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setRangeExpr(
                          source.pageCount > 1 ? `1-${source.pageCount}` : '1',
                        );
                        setStatusMsg(null);
                      }}
                    >
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setRangeExpr('');
                        setStatusMsg(null);
                      }}
                    >
                      Clear
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {previewPageNumbers.map((pageNum) => {
                  const thumbUrl = thumbnails[pageNum];
                  const extractOrder = extractOrderByPage.get(pageNum);
                  const isSelected = extractOrder !== undefined;
                  const chunkNumber = chunkIndexByPage.get(pageNum);

                  if (mode === 'extract') {
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleTogglePageClick(pageNum)}
                        className={cn(
                          'flex cursor-pointer flex-col gap-2 rounded-md border bg-background p-2.5 text-left transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                          isSelected
                            ? 'border-primary ring-2 ring-primary/30'
                            : 'opacity-50 hover:opacity-85',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="font-mono text-xs font-medium">p.{pageNum}</span>
                          {isSelected ? (
                            <Badge variant="default" className="gap-1 text-[10px]">
                              <Check className="size-3" aria-hidden />#{extractOrder}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px]">
                              Skipped
                            </Badge>
                          )}
                        </div>

                        <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded border bg-muted/30">
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={`Page ${pageNum}`}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <Loader2
                              className="size-4 animate-spin text-muted-foreground"
                              aria-hidden
                            />
                          )}
                        </div>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={pageNum}
                      className="flex flex-col gap-2 rounded-md border bg-background p-2.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-medium">p.{pageNum}</span>
                        {chunkNumber !== undefined && (
                          <Badge
                            variant={chunkNumber % 2 === 1 ? 'secondary' : 'outline'}
                            className="font-mono text-[10px]"
                          >
                            PDF #{chunkNumber}
                          </Badge>
                        )}
                      </div>

                      <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded border bg-muted/30">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={`Page ${pageNum}`}
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <Loader2
                            className="size-4 animate-spin text-muted-foreground"
                            aria-hidden
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {source.pageCount > thumbLimit && (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRenderingThumbs}
                    onClick={handleLoadMoreThumbnails}
                  >
                    Render more page previews (
                    {formatNumber(source.pageCount - thumbLimit)} remaining)
                  </Button>
                </div>
              )}
            </section>
          </>
        )}

        {statusMsg && (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
          >
            {statusMsg}
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
