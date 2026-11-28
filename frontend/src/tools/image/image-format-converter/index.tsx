import { AlertCircle, Download, ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { convertImageFile, formatNeedsOpaqueBackground } from './canvas';
import {
  DEFAULT_FORMAT_CONVERT_OPTIONS,
  buildConvertedFilename,
  type FormatConvertOptions,
  type TargetFormat,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const TARGET_OPTIONS: readonly SelectOptionItem<TargetFormat>[] = [
  { value: 'webp', label: 'WebP (.webp)' },
  { value: 'png', label: 'PNG (.png)' },
  { value: 'jpeg', label: 'JPEG (.jpg)' },
  { value: 'bmp24', label: 'BMP 24-bit (.bmp)' },
  { value: 'bmp32', label: 'BMP 32-bit RGBA (.bmp)' },
];

type SvgScaleStr = '1' | '2' | '3' | '4';

const SVG_SCALE_OPTIONS: readonly SelectOptionItem<SvgScaleStr>[] = [
  { value: '1', label: '1x (native SVG size)' },
  { value: '2', label: '2x (@2x HiDPI)' },
  { value: '3', label: '3x (@3x)' },
  { value: '4', label: '4x (@4x)' },
];

interface ConvertedRow {
  id: string;
  sourceFile: File;
  outputBlob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  outputFilename: string;
}

export default function ImageFormatConverterTool() {
  const bgPickerId = useId();
  const urlsRef = useRef<Set<string>>(new Set());
  const jobIdRef = useRef(0);

  const [files, setFiles] = useState<File[]>([]);
  const [options, setOptions] = useState<FormatConvertOptions>(DEFAULT_FORMAT_CONVERT_OPTIONS);
  const [rows, setRows] = useState<ConvertedRow[]>([]);
  const [isWorking, setIsWorking] = useState(false);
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

  function releaseRows(list: readonly ConvertedRow[]) {
    for (const r of list) {
      URL.revokeObjectURL(r.previewUrl);
      urlsRef.current.delete(r.previewUrl);
    }
  }

  async function runConversion(inputFiles: File[], nextOptions: FormatConvertOptions) {
    if (inputFiles.length === 0) return;
    const jobId = ++jobIdRef.current;
    setIsWorking(true);
    setError(null);

    try {
      const nextRows: ConvertedRow[] = [];
      for (let i = 0; i < inputFiles.length; i += 1) {
        const file = inputFiles[i];
        if (!file) continue;
        const converted = await convertImageFile(file, nextOptions);
        if (jobId !== jobIdRef.current) {
          releaseRows(nextRows);
          return;
        }
        nextRows.push({
          id: `${file.name}-${i}`,
          sourceFile: file,
          outputBlob: converted.blob,
          previewUrl: trackUrl(converted.blob),
          width: converted.width,
          height: converted.height,
          outputFilename: buildConvertedFilename(file.name, nextOptions.targetFormat),
        });
      }

      setRows((prev) => {
        releaseRows(prev);
        return nextRows;
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Format conversion failed.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsWorking(false);
      }
    }
  }

  function handleFilesSelected(selected: File[]) {
    setFiles(selected);
    void runConversion(selected, options);
  }

  function updateOptions(nextOptions: FormatConvertOptions) {
    setOptions(nextOptions);
    if (files.length > 0) {
      void runConversion(files, nextOptions);
    }
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseRows(rows);
    setFiles([]);
    setRows([]);
    setOptions(DEFAULT_FORMAT_CONVERT_OPTIONS);
    setError(null);
    setIsWorking(false);
  }

  const usesQuality = options.targetFormat === 'jpeg' || options.targetFormat === 'webp';
  const usesOpaqueFill = formatNeedsOpaqueBackground(options.targetFormat);

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,image/bmp,image/svg+xml,.png,.jpg,.jpeg,.webp,.bmp,.svg"
          multiple
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={handleFilesSelected}
          label="Drop PNG, JPEG, WebP, BMP, or SVG files here"
          hint="Single or batch conversion — includes pure browser 24/32-bit BMP encoder & SVG rasterizer"
        />

        <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
          <OptionsBar className="border-0 p-0">
            <SelectOption
              label="Convert to"
              value={options.targetFormat}
              options={TARGET_OPTIONS}
              onValueChange={(targetFormat) => updateOptions({ ...options, targetFormat })}
              triggerClassName="w-48"
            />
            <SelectOption
              label="SVG scale"
              value={String(options.svgScale) as SvgScaleStr}
              options={SVG_SCALE_OPTIONS}
              onValueChange={(v) =>
                updateOptions({
                  ...options,
                  svgScale: Number(v) as 1 | 2 | 3 | 4,
                })
              }
              triggerClassName="w-44"
            />
            <div className="flex items-center gap-2">
              <Label
                htmlFor={bgPickerId}
                className="text-sm text-muted-foreground"
                title="Applied behind transparent pixels when converting to JPEG or 24-bit BMP"
              >
                Background fill
              </Label>
              <input
                id={bgPickerId}
                type="color"
                disabled={!usesOpaqueFill}
                value={options.backgroundColor}
                onChange={(e) =>
                  updateOptions({ ...options, backgroundColor: e.target.value })
                }
                aria-label="Transparency background fill color"
                className="h-8 w-11 cursor-pointer rounded border bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-40"
              />
            </div>
          </OptionsBar>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex min-w-56 flex-1 flex-col gap-2 sm:max-w-xs">
              <div className="flex items-center justify-between text-xs">
                <Label className="text-xs font-medium">
                  Quality {!usesQuality && <span className="text-muted-foreground">(JPEG/WebP only)</span>}
                </Label>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {options.quality}%
                </span>
              </div>
              <Slider
                aria-label="Encoding quality"
                min={10}
                max={100}
                step={1}
                disabled={!usesQuality}
                value={[options.quality]}
                onValueChange={(vals) => {
                  const quality = vals[0];
                  if (quality !== undefined) updateOptions({ ...options, quality });
                }}
              />
            </div>

            {rows.length > 1 && (
              <Button
                type="button"
                disabled={isWorking}
                onClick={() => {
                  for (const row of rows) {
                    downloadBlob(row.outputBlob, row.outputFilename);
                  }
                }}
              >
                <Download aria-hidden />
                Download all ({rows.length})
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

        {isWorking && (
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <span>Converting {files.length} image(s)…</span>
          </div>
        )}

        {rows.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((row) => (
              <div
                key={row.id}
                className="flex flex-col justify-between gap-3 rounded-lg border bg-card p-3.5"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex h-44 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-2">
                    <img
                      src={row.previewUrl}
                      alt={`Converted ${row.outputFilename}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{row.outputFilename}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
                      <span>
                        {row.width} × {row.height}
                      </span>
                      <span>·</span>
                      <span>{formatBytes(row.sourceFile.size)}</span>
                      <span>→</span>
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {formatBytes(row.outputBlob.size)}
                      </Badge>
                    </div>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadBlob(row.outputBlob, row.outputFilename)}
                >
                  <Download aria-hidden />
                  Download {row.outputFilename.split('.').pop()?.toUpperCase()}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop images or SVGs above to convert formats locally.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
