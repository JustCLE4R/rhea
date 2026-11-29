import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  ShieldCheck,
  Stamp,
  Trash2,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import {
  renderSinglePdfPage,
  revokePreviewUrls,
  type PdfPagePreview,
} from '@/lib/pdf-thumbnails';
import { cn } from '@/lib/utils';
import {
  DEFAULT_WATERMARK_NUMBERS_OPTIONS,
  MAX_PDF_FILE_BYTES,
  applyWatermarkAndPageNumbers,
  formatPageNumberLabel,
  inspectPdfPageCount,
  validateWinAnsiText,
  type PageNumberFormat,
  type PageNumberPosition,
  type WatermarkLayout,
  type WatermarkNumbersOptions,
} from './logic';
import { toolMeta } from './meta';

const LAYOUT_OPTIONS: readonly { value: WatermarkLayout; label: string }[] = [
  { value: 'diagonal', label: 'Diagonal' },
  { value: 'centered', label: 'Horizontal Center' },
];

const POSITION_OPTIONS: readonly { value: PageNumberPosition; label: string }[] = [
  { value: 'bottom-center', label: 'Bottom Center' },
  { value: 'bottom-right', label: 'Bottom Right' },
  { value: 'top-right', label: 'Top Right' },
];

const FORMAT_OPTIONS: readonly { value: PageNumberFormat; label: string }[] = [
  { value: 'page-of-total', label: 'Page 1 of N' },
  { value: 'slash', label: '1 / N' },
];

interface LoadedSource {
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

export default function PdfWatermarkNumbersTool() {
  const wmTextId = useId();
  const wmColorId = useId();
  const wmSizeId = useId();
  const wmOpacityId = useId();
  const wmAngleId = useId();
  const startAtId = useId();

  const activeUrlsRef = useRef<Set<string>>(new Set());
  const previewAbortRef = useRef<AbortController | null>(null);

  const [source, setSource] = useState<LoadedSource | null>(null);
  const [previewPageNum, setPreviewPageNum] = useState(1);
  const [pagePreview, setPagePreview] = useState<PdfPagePreview | null>(null);
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);

  const [opts, setOpts] = useState<WatermarkNumbersOptions>(DEFAULT_WATERMARK_NUMBERS_OPTIONS);
  const [startAtRaw, setStartAtRaw] = useState('1');
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isStamping, setIsStamping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      previewAbortRef.current?.abort();
      revokePreviewUrls(urls);
      urls.clear();
    };
  }, []);

  function clearPagePreview() {
    previewAbortRef.current?.abort();
    revokePreviewUrls(activeUrlsRef.current);
    activeUrlsRef.current.clear();
    setPagePreview(null);
    setIsRenderingPreview(false);
  }

  function loadPagePreview(bytes: Uint8Array, pageNum: number) {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setIsRenderingPreview(true);

    void renderSinglePdfPage(bytes, pageNum, {
      maxDimensionPx: 720,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.preview) {
          revokePreviewUrls(activeUrlsRef.current);
          activeUrlsRef.current.clear();
          activeUrlsRef.current.add(res.preview.objectUrl);
          setPagePreview(res.preview);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsRenderingPreview(false);
        }
      });
  }

  const winAnsiWarning = useMemo(
    () => (opts.enableWatermark ? validateWinAnsiText(opts.watermarkText) : null),
    [opts.enableWatermark, opts.watermarkText],
  );

  const livePageLabel = useMemo(() => {
    const parsedStart = Number(startAtRaw);
    const total = source?.pageCount ?? 5;
    const idx = Math.max(0, previewPageNum - 1);
    return formatPageNumberLabel(
      idx,
      total,
      opts.pageNumberFormat,
      Number.isInteger(parsedStart) && parsedStart >= 0 ? parsedStart : 1,
    );
  }, [startAtRaw, source?.pageCount, previewPageNum, opts.pageNumberFormat]);

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    clearPagePreview();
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
        setPreviewPageNum(1);
        loadPagePreview(bytes, 1);
      }
    } catch {
      setError(`${file.name}: Failed to read PDF file.`);
    } finally {
      setIsLoadingFile(false);
    }
  }

  function handleStepPreviewPage(nextPage: number) {
    if (!source) return;
    const clamped = Math.min(source.pageCount, Math.max(1, nextPage));
    if (clamped === previewPageNum) return;
    setPreviewPageNum(clamped);
    loadPagePreview(source.bytes, clamped);
  }

  async function handleStamp() {
    if (!source) return;
    setError(null);
    setStatusMsg(null);

    const parsedStart = Number(startAtRaw);
    if (!Number.isInteger(parsedStart) || parsedStart < 0) {
      setError('Start-at page number must be a non-negative whole number (e.g. 1).');
      return;
    }

    setIsStamping(true);
    const result = await applyWatermarkAndPageNumbers(source.bytes, {
      ...opts,
      startAtNumber: parsedStart,
    });
    setIsStamping(false);

    if (result.error || !result.pdfBytes) {
      setError(result.error ?? 'Failed to stamp PDF.');
      return;
    }

    const base = source.name.replace(/\.pdf$/i, '') || 'document';
    const outName = `${base}-stamped.pdf`;
    const blob = new Blob([result.pdfBytes], { type: 'application/pdf' });
    downloadBlob(blob, outName);
    setStatusMsg(
      `Stamped ${formatNumber(result.pageCount)} ${result.pageCount === 1 ? 'page' : 'pages'} (${formatBytes(blob.size)}) as ${outName}.`,
    );
  }

  function handleReset() {
    clearPagePreview();
    setSource(null);
    setPreviewPageNum(1);
    setOpts(DEFAULT_WATERMARK_NUMBERS_OPTIONS);
    setStartAtRaw('1');
    setError(null);
    setStatusMsg(null);
  }

  // Exact PDF point dimensions for 1:1 proportional overlay scaling via CSS `cqw`
  const sheetWidthPt = pagePreview?.widthPt ?? 595;
  const sheetHeightPt = pagePreview?.heightPt ?? 842;
  const effectiveAngle = opts.watermarkLayout === 'centered' ? 0 : opts.watermarkAngle;
  const watermarkCqw = ((opts.watermarkFontSize / sheetWidthPt) * 100).toFixed(3);
  const pageNumCqw = ((10 / sheetWidthPt) * 100).toFixed(3);
  const marginPctX = ((24 / sheetWidthPt) * 100).toFixed(2);
  const marginPctY = ((24 / sheetHeightPt) * 100).toFixed(2);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser — live page previews are rendered in memory and files
            never leave your device. Built-in PDF fonts support WinAnsi (Western / Latin-1) text.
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
            hint="Single PDF document (preview works live before and after upload)"
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold">{source.name}</p>
              <Badge variant="secondary">
                {formatNumber(source.pageCount)}{' '}
                {source.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(source.size)}
              </Badge>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isStamping}
              onClick={() => {
                clearPagePreview();
                setSource(null);
                setPreviewPageNum(1);
                setStatusMsg(null);
              }}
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

        {(error || winAnsiWarning) && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {error ?? winAnsiWarning}
          </div>
        )}

        <div className="grid items-start gap-5 lg:grid-cols-12">
          {/* LEFT COLUMN: CONTROLS */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            {/* WATERMARK CARD */}
            <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Text Watermark</h2>
                <ToggleOption
                  label="Enable"
                  checked={opts.enableWatermark}
                  onCheckedChange={(enableWatermark) => {
                    setOpts((p) => ({ ...p, enableWatermark }));
                    setStatusMsg(null);
                  }}
                />
              </div>

              <div className={cn('flex flex-col gap-4', !opts.enableWatermark && 'opacity-50')}>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={wmTextId}>Watermark text</Label>
                  <Input
                    id={wmTextId}
                    disabled={!opts.enableWatermark}
                    value={opts.watermarkText}
                    aria-invalid={Boolean(winAnsiWarning)}
                    onChange={(e) => {
                      setOpts((p) => ({ ...p, watermarkText: e.target.value }));
                      setStatusMsg(null);
                    }}
                    placeholder="CONFIDENTIAL"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SelectOption
                    label="Layout"
                    value={opts.watermarkLayout}
                    options={LAYOUT_OPTIONS}
                    disabled={!opts.enableWatermark}
                    onValueChange={(watermarkLayout) =>
                      setOpts((p) => ({ ...p, watermarkLayout }))
                    }
                    triggerClassName="w-44"
                  />

                  <div className="flex items-center gap-2">
                    <Label htmlFor={wmColorId} className="text-sm text-muted-foreground">
                      Color
                    </Label>
                    <input
                      id={wmColorId}
                      type="color"
                      disabled={!opts.enableWatermark}
                      value={opts.watermarkColorHex}
                      onChange={(e) =>
                        setOpts((p) => ({ ...p, watermarkColorHex: e.target.value }))
                      }
                      className="h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5"
                    />
                    <code className="font-mono text-xs text-muted-foreground">
                      {opts.watermarkColorHex}
                    </code>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor={wmSizeId}>Font size ({opts.watermarkFontSize} pt)</Label>
                  <Slider
                    id={wmSizeId}
                    min={16}
                    max={120}
                    step={2}
                    disabled={!opts.enableWatermark}
                    value={[opts.watermarkFontSize]}
                    onValueChange={([v]) => {
                      if (v !== undefined) setOpts((p) => ({ ...p, watermarkFontSize: v }));
                    }}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor={wmOpacityId}>
                    Opacity ({Math.round(opts.watermarkOpacity * 100)}%)
                  </Label>
                  <Slider
                    id={wmOpacityId}
                    min={5}
                    max={100}
                    step={5}
                    disabled={!opts.enableWatermark}
                    value={[Math.round(opts.watermarkOpacity * 100)]}
                    onValueChange={([v]) => {
                      if (v !== undefined) setOpts((p) => ({ ...p, watermarkOpacity: v / 100 }));
                    }}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor={wmAngleId}
                      className={cn(opts.watermarkLayout === 'centered' && 'opacity-50')}
                    >
                      Angle ({effectiveAngle}°)
                    </Label>
                    {opts.watermarkLayout === 'centered' && (
                      <span className="text-xs text-muted-foreground">
                        Fixed at 0° when centered
                      </span>
                    )}
                  </div>
                  <Slider
                    id={wmAngleId}
                    min={-90}
                    max={90}
                    step={5}
                    disabled={!opts.enableWatermark || opts.watermarkLayout === 'centered'}
                    value={[opts.watermarkAngle]}
                    onValueChange={([v]) => {
                      if (v !== undefined) setOpts((p) => ({ ...p, watermarkAngle: v }));
                    }}
                  />
                </div>
              </div>
            </section>

            {/* PAGE NUMBERS CARD */}
            <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Page Numbers</h2>
                <ToggleOption
                  label="Enable"
                  checked={opts.enablePageNumbers}
                  onCheckedChange={(enablePageNumbers) => {
                    setOpts((p) => ({ ...p, enablePageNumbers }));
                    setStatusMsg(null);
                  }}
                />
              </div>

              <div className={cn('flex flex-col gap-4', !opts.enablePageNumbers && 'opacity-50')}>
                <SelectOption
                  label="Position"
                  value={opts.pageNumberPosition}
                  options={POSITION_OPTIONS}
                  disabled={!opts.enablePageNumbers}
                  onValueChange={(pageNumberPosition) =>
                    setOpts((p) => ({ ...p, pageNumberPosition }))
                  }
                  triggerClassName="w-44"
                />

                <SelectOption
                  label="Format"
                  value={opts.pageNumberFormat}
                  options={FORMAT_OPTIONS}
                  disabled={!opts.enablePageNumbers}
                  onValueChange={(pageNumberFormat) =>
                    setOpts((p) => ({ ...p, pageNumberFormat }))
                  }
                  triggerClassName="w-44"
                />

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={startAtId}>Start numbering at</Label>
                  <Input
                    id={startAtId}
                    type="number"
                    min={0}
                    disabled={!opts.enablePageNumbers}
                    value={startAtRaw}
                    onChange={(e) => setStartAtRaw(e.target.value)}
                    className="w-32"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t pt-4">
                <Button
                  type="button"
                  disabled={
                    !source ||
                    isStamping ||
                    Boolean(winAnsiWarning) ||
                    (!opts.enableWatermark && !opts.enablePageNumbers)
                  }
                  onClick={() => void handleStamp()}
                >
                  {isStamping ? (
                    <>
                      <Loader2 className="animate-spin" aria-hidden />
                      Stamping PDF…
                    </>
                  ) : (
                    <>
                      <Download aria-hidden />
                      <Stamp className="sr-only" aria-hidden />
                      Stamp & download PDF
                    </>
                  )}
                </Button>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: LIVE PAGE PREVIEW */}
          <section className="flex flex-col gap-3 rounded-lg border bg-card p-4 lg:sticky lg:top-4 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Live Stamp Preview</h2>
                <p className="text-xs text-muted-foreground">
                  {source
                    ? `${sheetWidthPt} × ${sheetHeightPt} pt`
                    : 'Sample A4 sheet (upload a PDF to preview your actual pages)'}
                </p>
              </div>

              {source && source.pageCount > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    disabled={previewPageNum <= 1 || isRenderingPreview}
                    onClick={() => handleStepPreviewPage(previewPageNum - 1)}
                    aria-label="Previous page preview"
                  >
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span className="font-mono text-xs text-muted-foreground">
                    Page {formatNumber(previewPageNum)} / {formatNumber(source.pageCount)}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    disabled={previewPageNum >= source.pageCount || isRenderingPreview}
                    onClick={() => handleStepPreviewPage(previewPageNum + 1)}
                    aria-label="Next page preview"
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-center rounded-md border bg-muted/40 p-4">
              {/* Proportional PDF page sheet using CSS inline-size container queries */}
              <div
                style={{
                  aspectRatio: `${sheetWidthPt} / ${sheetHeightPt}`,
                  containerType: 'inline-size',
                }}
                className="relative w-full max-w-[24rem] overflow-hidden rounded border bg-white text-neutral-800 shadow-sm select-none"
              >
                {pagePreview ? (
                  <img
                    src={pagePreview.objectUrl}
                    alt={`Page ${previewPageNum} preview`}
                    className="size-full object-contain"
                  />
                ) : (
                  /* Realistic sample document lines before file upload */
                  <div className="flex size-full flex-col gap-3 p-[8%] opacity-40">
                    <div className="h-3 w-2/5 rounded bg-neutral-400" />
                    <div className="h-2 w-1/4 rounded bg-neutral-300" />
                    <div className="mt-2 flex flex-col gap-2">
                      <div className="h-2 w-full rounded bg-neutral-300" />
                      <div className="h-2 w-11/12 rounded bg-neutral-300" />
                      <div className="h-2 w-4/5 rounded bg-neutral-300" />
                    </div>
                    <div className="mt-3 flex flex-col gap-2">
                      <div className="h-2 w-full rounded bg-neutral-300" />
                      <div className="h-2 w-10/12 rounded bg-neutral-300" />
                      <div className="h-2 w-full rounded bg-neutral-300" />
                      <div className="h-2 w-3/4 rounded bg-neutral-300" />
                    </div>
                  </div>
                )}

                {isRenderingPreview && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60">
                    <Loader2 className="size-5 animate-spin text-neutral-600" aria-hidden />
                  </div>
                )}

                {/* Live proportional Watermark overlay (matches pdf-lib counter-clockwise degrees) */}
                {opts.enableWatermark && opts.watermarkText.trim() && (
                  <div
                    aria-hidden
                    style={{
                      color: opts.watermarkColorHex,
                      opacity: opts.watermarkOpacity,
                      fontSize: `${watermarkCqw}cqw`,
                      transform: `translate(-50%, -50%) rotate(${-effectiveAngle}deg)`,
                    }}
                    className="pointer-events-none absolute top-1/2 left-1/2 font-sans leading-none font-bold whitespace-nowrap"
                  >
                    {opts.watermarkText.trim()}
                  </div>
                )}

                {/* Live proportional Page Number overlay */}
                {opts.enablePageNumbers && (
                  <div
                    aria-hidden
                    style={{
                      fontSize: `${pageNumCqw}cqw`,
                      color: 'rgb(71, 82, 97)',
                      opacity: 0.9,
                      ...(opts.pageNumberPosition === 'bottom-center'
                        ? {
                            bottom: `${marginPctY}%`,
                            left: '50%',
                            transform: 'translateX(-50%)',
                          }
                        : opts.pageNumberPosition === 'bottom-right'
                          ? {
                              bottom: `${marginPctY}%`,
                              right: `${marginPctX}%`,
                            }
                          : {
                              top: `${marginPctY}%`,
                              right: `${marginPctX}%`,
                            }),
                    }}
                    className="pointer-events-none absolute font-sans leading-none whitespace-nowrap"
                  >
                    {livePageLabel}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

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
