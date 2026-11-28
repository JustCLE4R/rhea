import { AlertCircle, Download, ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { loadImageFromFile, renderResizedImageBlob } from './canvas';
import {
  DEFAULT_RESIZE_OPTIONS,
  buildResizedFilename,
  compareByteSizes,
  computeProportionalHeight,
  computeProportionalWidth,
  resolveTargetDimensions,
  type OutputImageMime,
  type ResampleQuality,
  type ResizeMode,
  type ResizeOptions,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const MODE_OPTIONS: readonly SelectOptionItem<ResizeMode>[] = [
  { value: 'dimensions', label: 'Exact pixels (W × H)' },
  { value: 'percentage', label: 'Scale percentage (%)' },
];

const FORMAT_OPTIONS: readonly SelectOptionItem<OutputImageMime>[] = [
  { value: 'image/webp', label: 'WebP' },
  { value: 'image/jpeg', label: 'JPEG' },
  { value: 'image/png', label: 'PNG (lossless)' },
];

const SMOOTHING_OPTIONS: readonly SelectOptionItem<ResampleQuality>[] = [
  { value: 'high', label: 'High (smooth)' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low (fast)' },
];

interface SourceState {
  file: File;
  image: HTMLImageElement;
  width: number;
  height: number;
  previewUrl: string;
}

interface OutputState {
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

export default function ImageResizerTool() {
  const widthInputId = useId();
  const heightInputId = useId();

  const urlsRef = useRef<Set<string>>(new Set());
  const jobIdRef = useRef(0);

  const [source, setSource] = useState<SourceState | null>(null);
  const [options, setOptions] = useState<ResizeOptions>(DEFAULT_RESIZE_OPTIONS);
  const [output, setOutput] = useState<OutputState | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trackedUrls = urlsRef.current;
    return () => {
      for (const url of trackedUrls) {
        URL.revokeObjectURL(url);
      }
      trackedUrls.clear();
    };
  }, []);

  function trackUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    urlsRef.current.add(url);
    return url;
  }

  function releaseUrl(url: string | undefined) {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  }

  async function executeResize(activeSource: SourceState, nextOptions: ResizeOptions) {
    const resolved = resolveTargetDimensions(activeSource.width, activeSource.height, nextOptions);
    if (resolved.error) {
      setError(resolved.error);
      return;
    }

    const jobId = ++jobIdRef.current;
    setIsWorking(true);
    setError(null);

    try {
      const blob = await renderResizedImageBlob(
        activeSource.image,
        resolved.width,
        resolved.height,
        nextOptions.format,
        nextOptions.quality,
        nextOptions.smoothing,
        nextOptions.jpegBackground,
      );
      if (jobId !== jobIdRef.current) return;

      const nextPreviewUrl = trackUrl(blob);
      setOutput((prev) => {
        releaseUrl(prev?.previewUrl);
        return {
          blob,
          width: resolved.width,
          height: resolved.height,
          previewUrl: nextPreviewUrl,
        };
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to resize image.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsWorking(false);
      }
    }
  }

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;

    setError(null);
    setIsWorking(true);
    try {
      const loaded = await loadImageFromFile(file);
      const srcPreviewUrl = trackUrl(file);
      const nextSource: SourceState = {
        file,
        image: loaded.image,
        width: loaded.width,
        height: loaded.height,
        previewUrl: srcPreviewUrl,
      };
      const initialOptions: ResizeOptions = {
        ...options,
        width: loaded.width,
        height: loaded.height,
      };
      setSource((prev) => {
        releaseUrl(prev?.previewUrl);
        return nextSource;
      });
      setOptions(initialOptions);
      await executeResize(nextSource, initialOptions);
    } catch (err) {
      setIsWorking(false);
      setError(err instanceof Error ? err.message : 'Unable to load image file.');
    }
  }

  function updateOptions(nextOptions: ResizeOptions) {
    setOptions(nextOptions);
    if (source) {
      void executeResize(source, nextOptions);
    }
  }

  function handleWidthChange(raw: string) {
    const num = Number(raw);
    const nextWidth = Number.isFinite(num) ? Math.round(num) : 0;
    const nextHeight =
      options.lockAspectRatio && source && nextWidth > 0
        ? computeProportionalHeight(source.width, source.height, nextWidth)
        : options.height;
    updateOptions({ ...options, width: nextWidth, height: nextHeight });
  }

  function handleHeightChange(raw: string) {
    const num = Number(raw);
    const nextHeight = Number.isFinite(num) ? Math.round(num) : 0;
    const nextWidth =
      options.lockAspectRatio && source && nextHeight > 0
        ? computeProportionalWidth(source.width, source.height, nextHeight)
        : options.width;
    updateOptions({ ...options, width: nextWidth, height: nextHeight });
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseUrl(source?.previewUrl);
    releaseUrl(output?.previewUrl);
    setSource(null);
    setOutput(null);
    setOptions(DEFAULT_RESIZE_OPTIONS);
    setError(null);
    setIsWorking(false);
  }

  const sizeDelta = useMemo(() => {
    if (!source || !output) return null;
    return compareByteSizes(source.file.size, output.blob.size);
  }, [source, output]);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop a PNG, JPEG, or WebP image here, or click to browse"
          hint="Processed locally in your browser — never uploaded"
        />

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}

        {source ? (
          <>
            <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <OptionsBar className="border-0 p-0">
                <SelectOption
                  label="Resize by"
                  value={options.mode}
                  options={MODE_OPTIONS}
                  onValueChange={(mode) => updateOptions({ ...options, mode })}
                  triggerClassName="w-48"
                />
                <SelectOption
                  label="Output format"
                  value={options.format}
                  options={FORMAT_OPTIONS}
                  onValueChange={(format) => updateOptions({ ...options, format })}
                  triggerClassName="w-40"
                />
                <SelectOption
                  label="Resampling"
                  value={options.smoothing}
                  options={SMOOTHING_OPTIONS}
                  onValueChange={(smoothing) => updateOptions({ ...options, smoothing })}
                  triggerClassName="w-40"
                />
              </OptionsBar>

              {options.mode === 'dimensions' ? (
                <div className="flex flex-wrap items-end gap-4 pt-1">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={widthInputId} className="text-xs text-muted-foreground">
                      Width (px)
                    </Label>
                    <Input
                      id={widthInputId}
                      type="number"
                      min={1}
                      max={8192}
                      value={options.width || ''}
                      onChange={(e) => handleWidthChange(e.target.value)}
                      className="h-9 w-32 font-mono text-sm"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={heightInputId} className="text-xs text-muted-foreground">
                      Height (px)
                    </Label>
                    <Input
                      id={heightInputId}
                      type="number"
                      min={1}
                      max={8192}
                      value={options.height || ''}
                      onChange={(e) => handleHeightChange(e.target.value)}
                      className="h-9 w-32 font-mono text-sm"
                    />
                  </div>
                  <div className="pb-1.5">
                    <ToggleOption
                      label="Lock aspect ratio"
                      checked={options.lockAspectRatio}
                      onCheckedChange={(lockAspectRatio) => {
                        const syncedHeight =
                          lockAspectRatio && options.width > 0
                            ? computeProportionalHeight(source.width, source.height, options.width)
                            : options.height;
                        updateOptions({
                          ...options,
                          lockAspectRatio,
                          height: syncedHeight,
                        });
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2 pt-1 sm:max-w-md">
                  <div className="flex items-center justify-between text-xs">
                    <Label className="text-xs font-medium">Scale percentage</Label>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {options.percentage}%
                    </span>
                  </div>
                  <Slider
                    aria-label="Scale percentage"
                    min={5}
                    max={200}
                    step={5}
                    value={[options.percentage]}
                    onValueChange={(vals) => {
                      const percentage = vals[0];
                      if (percentage !== undefined) {
                        updateOptions({ ...options, percentage });
                      }
                    }}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <div className="flex min-w-56 flex-1 flex-col gap-2 sm:max-w-xs">
                  <div className="flex items-center justify-between text-xs">
                    <Label className="text-xs font-medium">
                      Quality{' '}
                      {options.format === 'image/png' && (
                        <span className="font-normal text-muted-foreground">
                          (lossless for PNG)
                        </span>
                      )}
                    </Label>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {options.quality}%
                    </span>
                  </div>
                  <Slider
                    aria-label="Compression quality"
                    min={10}
                    max={100}
                    step={1}
                    disabled={options.format === 'image/png'}
                    value={[options.quality]}
                    onValueChange={(vals) => {
                      const quality = vals[0];
                      if (quality !== undefined) {
                        updateOptions({ ...options, quality });
                      }
                    }}
                  />
                </div>

                {output && (
                  <Button
                    type="button"
                    disabled={isWorking}
                    onClick={() =>
                      downloadBlob(
                        output.blob,
                        buildResizedFilename(
                          source.file.name,
                          output.width,
                          output.height,
                          options.format,
                        ),
                      )
                    }
                  >
                    {isWorking ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : (
                      <Download aria-hidden />
                    )}
                    Download resized image
                  </Button>
                )}
              </div>
            </div>

            <SplitPane>
              <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Original</h2>
                  <span className="font-mono text-xs text-muted-foreground">
                    {source.width} × {source.height} px · {formatBytes(source.file.size)}
                  </span>
                </div>
                <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                  <img
                    src={source.previewUrl}
                    alt={`Original ${source.file.name}`}
                    className="max-h-80 max-w-full object-contain"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Resized Preview</h2>
                  {output && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">
                        {output.width} × {output.height} px · {formatBytes(output.blob.size)}
                      </span>
                      {sizeDelta && (
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {sizeDelta.summaryLabel}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                  {output ? (
                    <img
                      src={output.previewUrl}
                      alt="Resized preview"
                      className="max-h-80 max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Adjust dimensions above to preview output.
                    </span>
                  )}
                </div>
              </div>
            </SplitPane>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Select an image above to inspect dimensions and resize locally.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
