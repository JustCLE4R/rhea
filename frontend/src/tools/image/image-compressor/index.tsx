import { AlertCircle, Download, ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { SplitPane } from '@/components/tool-kit/SplitPane';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { compressImageFile } from './canvas';
import {
  DEFAULT_COMPRESS_OPTIONS,
  aggregateBatchCompression,
  buildCompressedFilename,
  calculateCompressionStats,
  type CompressMime,
  type CompressOptions,
  type CompressOutputSetting,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const FORMAT_OPTIONS: readonly SelectOptionItem<CompressOutputSetting>[] = [
  { value: 'image/webp', label: 'WebP (best savings)' },
  { value: 'original', label: 'Keep original format' },
  { value: 'image/jpeg', label: 'JPEG' },
  { value: 'image/png', label: 'PNG (lossless)' },
];

type MaxDimOption = '0' | '3840' | '2560' | '1920' | '1280' | '800';

const MAX_DIM_OPTIONS: readonly SelectOptionItem<MaxDimOption>[] = [
  { value: '0', label: 'Original dimensions' },
  { value: '3840', label: 'Max 3840 px (4K)' },
  { value: '2560', label: 'Max 2560 px (QHD)' },
  { value: '1920', label: 'Max 1920 px (Full HD)' },
  { value: '1280', label: 'Max 1280 px (HD)' },
  { value: '800', label: 'Max 800 px (Web)' },
];

interface BatchItem {
  id: string;
  file: File;
  originalUrl: string;
  compressedBlob: Blob;
  compressedUrl: string;
  mime: CompressMime;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
}

export default function ImageCompressorTool() {
  const urlsRef = useRef<Set<string>>(new Set());
  const jobIdRef = useRef(0);

  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [options, setOptions] = useState<CompressOptions>(DEFAULT_COMPRESS_OPTIONS);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const tracked = urlsRef.current;
    return () => {
      for (const u of tracked) {
        URL.revokeObjectURL(u);
      }
      tracked.clear();
    };
  }, []);

  function trackUrl(blob: Blob): string {
    const u = URL.createObjectURL(blob);
    urlsRef.current.add(u);
    return u;
  }

  function releaseItems(list: readonly BatchItem[]) {
    for (const item of list) {
      URL.revokeObjectURL(item.originalUrl);
      URL.revokeObjectURL(item.compressedUrl);
      urlsRef.current.delete(item.originalUrl);
      urlsRef.current.delete(item.compressedUrl);
    }
  }

  async function runCompressionBatch(files: File[], nextOptions: CompressOptions) {
    if (files.length === 0) return;
    const jobId = ++jobIdRef.current;
    setIsCompressing(true);
    setError(null);

    try {
      const results: BatchItem[] = [];
      for (let idx = 0; idx < files.length; idx += 1) {
        const file = files[idx];
        if (!file) continue;
        const out = await compressImageFile(file, nextOptions);
        if (jobId !== jobIdRef.current) {
          releaseItems(results);
          return;
        }
        results.push({
          id: `${file.name}-${idx}`,
          file,
          originalUrl: trackUrl(file),
          compressedBlob: out.blob,
          compressedUrl: trackUrl(out.blob),
          mime: out.mime,
          originalWidth: out.originalWidth,
          originalHeight: out.originalHeight,
          outputWidth: out.outputWidth,
          outputHeight: out.outputHeight,
        });
      }

      setItems((prev) => {
        releaseItems(prev);
        return results;
      });
      setSelectedId((prev) => {
        const stillExists = results.some((r) => r.id === prev);
        return stillExists ? prev : (results[0]?.id ?? null);
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Batch compression failed.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsCompressing(false);
      }
    }
  }

  function handleFilesSelected(newFiles: File[]) {
    setSourceFiles(newFiles);
    void runCompressionBatch(newFiles, options);
  }

  function updateOptions(nextOptions: CompressOptions) {
    setOptions(nextOptions);
    if (sourceFiles.length > 0) {
      void runCompressionBatch(sourceFiles, nextOptions);
    }
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseItems(items);
    setSourceFiles([]);
    setItems([]);
    setSelectedId(null);
    setOptions(DEFAULT_COMPRESS_OPTIONS);
    setError(null);
    setIsCompressing(false);
  }

  const batchSummary = useMemo(
    () =>
      aggregateBatchCompression(
        items.map((item) => ({
          originalBytes: item.file.size,
          compressedBytes: item.compressedBlob.size,
        })),
      ),
    [items],
  );

  const selectedItem = items.find((i) => i.id === selectedId) ?? items[0] ?? null;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          multiple
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={handleFilesSelected}
          label="Drop one or more JPEG, PNG, or WebP images here"
          hint="Batch compress locally — files never leave your device"
        />

        <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <OptionsBar className="border-0 p-0">
            <SelectOption
              label="Output format"
              value={options.outputFormat}
              options={FORMAT_OPTIONS}
              onValueChange={(outputFormat) => updateOptions({ ...options, outputFormat })}
              triggerClassName="w-48"
            />
            <SelectOption
              label="Max dimension"
              value={String(options.maxDimension) as MaxDimOption}
              options={MAX_DIM_OPTIONS}
              onValueChange={(val) =>
                updateOptions({ ...options, maxDimension: Number(val) })
              }
              triggerClassName="w-48"
            />
          </OptionsBar>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex min-w-60 flex-1 flex-col gap-2 sm:max-w-sm">
              <div className="flex items-center justify-between text-xs">
                <Label className="text-xs font-medium">
                  Compression quality{' '}
                  {options.outputFormat === 'image/png' && (
                    <span className="font-normal text-muted-foreground">(lossless PNG)</span>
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
                disabled={options.outputFormat === 'image/png'}
                value={[options.quality]}
                onValueChange={(vals) => {
                  const quality = vals[0];
                  if (quality !== undefined) {
                    updateOptions({ ...options, quality });
                  }
                }}
              />
            </div>

            {items.length > 1 && (
              <Button
                type="button"
                disabled={isCompressing}
                onClick={() => {
                  for (const item of items) {
                    downloadBlob(
                      item.compressedBlob,
                      buildCompressedFilename(item.file.name, item.mime),
                    );
                  }
                }}
              >
                <Download aria-hidden />
                Download all ({items.length})
              </Button>
            )}
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}

        {isCompressing && (
          <div
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Compressing {sourceFiles.length} image(s) locally…</span>
          </div>
        )}

        {items.length > 0 ? (
          <>
            {/* Batch Savings Summary + Item List */}
            <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  Batch Summary ({items.length} {items.length === 1 ? 'file' : 'files'})
                </h2>
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span>{formatBytes(batchSummary.totalOriginal)}</span>
                  <span>→</span>
                  <span className="font-semibold">{formatBytes(batchSummary.totalCompressed)}</span>
                  <Badge variant="secondary">
                    {batchSummary.savedPercent >= 0
                      ? `-${batchSummary.savedPercent}% saved`
                      : `+${Math.abs(batchSummary.savedPercent)}% larger`}
                  </Badge>
                </div>
              </div>

              <div className="divide-y rounded-md border">
                {items.map((item) => {
                  const stats = calculateCompressionStats(
                    item.file.size,
                    item.compressedBlob.size,
                  );
                  const active = selectedItem?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs',
                        active && 'bg-accent/40',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <img
                          src={item.compressedUrl}
                          alt=""
                          className="size-9 shrink-0 rounded border object-cover"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">
                            {item.file.name}
                          </div>
                          <div className="font-mono text-muted-foreground">
                            {formatBytes(item.file.size)} → {formatBytes(item.compressedBlob.size)} (
                            {stats.savedPercent >= 0
                              ? `-${stats.savedPercent}%`
                              : `+${Math.abs(stats.savedPercent)}%`}
                            )
                          </div>
                        </div>
                      </button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          downloadBlob(
                            item.compressedBlob,
                            buildCompressedFilename(item.file.name, item.mime),
                          )
                        }
                      >
                        <Download aria-hidden />
                        Download
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Side-by-Side Visual Comparison */}
            {selectedItem && (
              <SplitPane>
                <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Original · {selectedItem.file.name}</span>
                    <span className="font-mono text-muted-foreground">
                      {selectedItem.originalWidth} × {selectedItem.originalHeight} ·{' '}
                      {formatBytes(selectedItem.file.size)}
                    </span>
                  </div>
                  <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                    <img
                      src={selectedItem.originalUrl}
                      alt="Original before compression"
                      className="max-h-80 max-w-full object-contain"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Compressed ({selectedItem.mime})</span>
                    <span className="font-mono text-muted-foreground">
                      {selectedItem.outputWidth} × {selectedItem.outputHeight} ·{' '}
                      {formatBytes(selectedItem.compressedBlob.size)}
                    </span>
                  </div>
                  <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                    <img
                      src={selectedItem.compressedUrl}
                      alt="Compressed output"
                      className="max-h-80 max-w-full object-contain"
                    />
                  </div>
                </div>
              </SplitPane>
            )}
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop one or more images above to compare file-size savings side by side.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
