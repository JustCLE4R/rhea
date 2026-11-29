import {
  Download,
  FileArchive,
  Images,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAX_PDF_FILE_BYTES,
  inspectPdfPageCount,
  packImagesToZip,
  parsePageRangeExpression,
  stripPdfExtension,
  type ImageOutputFormat,
  type RenderScaleOption,
} from './logic';
import { toolMeta } from './meta';
import { renderPdfPagesToImages, type RenderedPageImage } from './render';

const FORMAT_OPTIONS: readonly { value: ImageOutputFormat; label: string }[] = [
  { value: 'png', label: 'PNG (Lossless)' },
  { value: 'jpeg', label: 'JPEG' },
];

const SCALE_OPTIONS: readonly { value: RenderScaleOption; label: string }[] = [
  { value: '1', label: '1x (72 DPI)' },
  { value: '1.5', label: '1.5x (108 DPI)' },
  { value: '2', label: '2x (144 DPI)' },
];

interface SourcePdf {
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
}

interface PreviewCardItem extends RenderedPageImage {
  previewUrl: string;
}

export default function PdfToImageTool() {
  const rangeId = useId();
  const qualityId = useId();
  const activeUrlsRef = useRef<Set<string>>(new Set());
  const abortControllerRef = useRef<AbortController | null>(null);

  const [source, setSource] = useState<SourcePdf | null>(null);
  const [rangeExpr, setRangeExpr] = useState('');
  const [format, setFormat] = useState<ImageOutputFormat>('png');
  const [jpegQualityPct, setJpegQualityPct] = useState(90);
  const [scale, setScale] = useState<RenderScaleOption>('1.5');

  const [isInspecting, setIsInspecting] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [results, setResults] = useState<PreviewCardItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      abortControllerRef.current?.abort();
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  function clearRenderedPreviews() {
    for (const url of activeUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeUrlsRef.current.clear();
    setResults([]);
  }

  const parsedRange = useMemo(() => {
    if (!source) return { pages: [] as number[], error: null };
    return parsePageRangeExpression(rangeExpr, source.pageCount);
  }, [source, rangeExpr]);

  async function handleFileSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    abortControllerRef.current?.abort();
    clearRenderedPreviews();
    setError(null);
    setStatusMsg(null);
    setIsInspecting(true);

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
        setRangeExpr(inspected.pageCount > 1 ? `1-${inspected.pageCount}` : '1');
      }
    } catch {
      setError(`${file.name}: Failed to read PDF file.`);
    } finally {
      setIsInspecting(false);
    }
  }

  async function handleRender() {
    if (!source || parsedRange.error || parsedRange.pages.length === 0) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    clearRenderedPreviews();
    setError(null);
    setStatusMsg(null);
    setIsRendering(true);
    setProgressText(`Preparing PDF engine…`);

    const outcome = await renderPdfPagesToImages({
      pdfBytes: source.bytes,
      pdfFileName: source.name,
      pages: parsedRange.pages,
      format,
      jpegQuality: jpegQualityPct / 100,
      scale: Number(scale),
      signal: controller.signal,
      onProgress: (completed, total, currentPage) => {
        setProgressText(
          `Rendering page ${formatNumber(completed + 1)} of ${formatNumber(total)} (PDF p.${formatNumber(currentPage)})…`,
        );
      },
    });

    setIsRendering(false);
    setProgressText(null);

    if (outcome.cancelled) {
      setStatusMsg('Rendering cancelled.');
      return;
    }

    if (outcome.error) {
      setError(outcome.error);
      return;
    }

    const withUrls: PreviewCardItem[] = outcome.images.map((img) => {
      const previewUrl = URL.createObjectURL(img.blob);
      activeUrlsRef.current.add(previewUrl);
      return { ...img, previewUrl };
    });

    setResults(withUrls);
    setStatusMsg(
      `Rendered ${formatNumber(withUrls.length)} ${withUrls.length === 1 ? 'page' : 'pages'} as ${format.toUpperCase()} at ${scale}x.`,
    );
  }

  function handleCancelRender() {
    abortControllerRef.current?.abort();
  }

  async function handleDownloadZip() {
    if (!source || results.length === 0) return;
    setError(null);
    setIsZipping(true);

    const packed = await packImagesToZip(
      results.map((r) => ({ fileName: r.fileName, bytes: r.bytes })),
    );
    setIsZipping(false);

    if (packed.error || !packed.zipBytes) {
      setError(packed.error ?? 'Failed to build ZIP archive.');
      return;
    }

    const zipName = `${stripPdfExtension(source.name)}-images.zip`;
    downloadBlob(new Blob([packed.zipBytes], { type: 'application/zip' }), zipName);
  }

  function handleReset() {
    abortControllerRef.current?.abort();
    clearRenderedPreviews();
    setSource(null);
    setRangeExpr('');
    setFormat('png');
    setJpegQualityPct(90);
    setScale('1.5');
    setProgressText(null);
    setError(null);
    setStatusMsg(null);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Processed locally in your browser via bundled PDF.js — zero external CDN calls and files
            never leave your device. Recommended under ~25–50 MB.
          </span>
        </div>

        {!source ? (
          <FileDropzone
            accept="application/pdf,.pdf"
            maxSizeBytes={MAX_PDF_FILE_BYTES}
            disabled={isInspecting}
            onFilesSelected={(selected) => void handleFileSelected(selected)}
            onFilesRejected={(rejections) =>
              setError(rejections.map((r) => r.message).join(' · '))
            }
            label="Drop a PDF file here or click to browse"
            hint="Single PDF document"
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
              disabled={isRendering}
              onClick={handleReset}
            >
              <Trash2 aria-hidden />
              Remove PDF
            </Button>
          </div>
        )}

        {isInspecting && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Inspecting PDF document…</span>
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
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={rangeId}>
                  Page range (1–{formatNumber(source.pageCount)})
                </Label>
                <Input
                  id={rangeId}
                  value={rangeExpr}
                  disabled={isRendering}
                  aria-invalid={Boolean(parsedRange.error)}
                  onChange={(e) => setRangeExpr(e.target.value)}
                  placeholder="e.g. 1-5, 8"
                />
                {parsedRange.error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {parsedRange.error}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(parsedRange.pages.length)}{' '}
                    {parsedRange.pages.length === 1 ? 'page' : 'pages'} selected
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor={qualityId}
                    className={cn(format === 'png' && 'opacity-50')}
                  >
                    JPEG quality ({jpegQualityPct}%)
                  </Label>
                  {format === 'png' && (
                    <span className="text-xs text-muted-foreground">
                      Lossless PNG ignores quality
                    </span>
                  )}
                </div>
                <Slider
                  id={qualityId}
                  min={10}
                  max={100}
                  step={5}
                  disabled={format === 'png' || isRendering}
                  value={[jpegQualityPct]}
                  onValueChange={([val]) => {
                    if (val !== undefined) setJpegQualityPct(val);
                  }}
                />
              </div>
            </div>

            <OptionsBar className="justify-between">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <SelectOption
                  label="Format"
                  value={format}
                  options={FORMAT_OPTIONS}
                  disabled={isRendering}
                  onValueChange={setFormat}
                  triggerClassName="w-40"
                />
                <SelectOption
                  label="Render scale"
                  value={scale}
                  options={SCALE_OPTIONS}
                  disabled={isRendering}
                  onValueChange={setScale}
                  triggerClassName="w-36"
                />
              </div>

              <div className="flex items-center gap-2">
                {isRendering ? (
                  <Button type="button" variant="outline" onClick={handleCancelRender}>
                    <X aria-hidden />
                    Cancel
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={Boolean(parsedRange.error) || parsedRange.pages.length === 0}
                    onClick={() => void handleRender()}
                  >
                    <Images aria-hidden />
                    Render {formatNumber(parsedRange.pages.length)}{' '}
                    {parsedRange.pages.length === 1 ? 'page' : 'pages'}
                  </Button>
                )}
              </div>
            </OptionsBar>

            {isRendering && progressText && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2.5 text-sm text-foreground"
              >
                <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
                <span>{progressText}</span>
              </div>
            )}
          </div>
        )}

        {statusMsg && !isRendering && (
          <div
            role="status"
            className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
          >
            {statusMsg}
          </div>
        )}

        {results.length > 0 && (
          <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                Rendered Images ({formatNumber(results.length)})
              </h2>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={isZipping}
                onClick={() => void handleDownloadZip()}
              >
                {isZipping ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden />
                    Packaging ZIP…
                  </>
                ) : (
                  <>
                    <FileArchive aria-hidden />
                    Download all as ZIP
                  </>
                )}
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {results.map((item) => (
                <div
                  key={item.fileName}
                  className="flex flex-col gap-3 rounded-md border bg-background p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      Page {item.pageNumber}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {item.width} × {item.height} px · {formatBytes(item.blob.size)}
                    </span>
                  </div>

                  <div className="flex h-44 items-center justify-center overflow-hidden rounded border bg-muted/30">
                    <img
                      src={item.previewUrl}
                      alt={`Rendered page ${item.pageNumber}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {item.fileName}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => downloadBlob(item.blob, item.fileName)}
                    >
                      <Download aria-hidden />
                      Save
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
