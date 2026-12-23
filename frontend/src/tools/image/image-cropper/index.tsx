import {
  AlertCircle,
  CaretsToAxisDashedHorizontal,
  CaretsToAxisDashedVertical,
  Download,
  ImageIcon,
  Loader2,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { exportCroppedBlob, loadCropSource, renderOrientedCanvas } from './canvas';
import {
  DEFAULT_CROP_BOX,
  buildCroppedFilename,
  clampCropBox,
  fitCropBoxForAspect,
  rotate90Clockwise,
  rotate90CounterClockwise,
  type AspectPreset,
  type CropBoxPercent,
  type CropOutputMime,
  type RotationDegrees,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const ASPECT_PRESETS: readonly { value: AspectPreset; label: string }[] = [
  { value: 'free', label: 'Free' },
  { value: '1:1', label: '1:1' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '9:16', label: '9:16' },
];

const FORMAT_OPTIONS: readonly SelectOptionItem<CropOutputMime>[] = [
  { value: 'image/png', label: 'PNG' },
  { value: 'image/jpeg', label: 'JPEG' },
  { value: 'image/webp', label: 'WebP' },
];

interface LoadedSource {
  file: File;
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
}

interface OrientedPreview {
  canvas: HTMLCanvasElement;
  url: string;
}

interface CroppedResult {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

export default function ImageCropperTool() {
  const urlsRef = useRef<Set<string>>(new Set());
  const stageRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    boxX: number;
    boxY: number;
  } | null>(null);
  const jobIdRef = useRef(0);

  const [source, setSource] = useState<LoadedSource | null>(null);
  const [oriented, setOriented] = useState<OrientedPreview | null>(null);
  const [rotation, setRotation] = useState<RotationDegrees>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [preset, setPreset] = useState<AspectPreset>('free');
  const [cropBox, setCropBox] = useState<CropBoxPercent>(DEFAULT_CROP_BOX);
  const [format, setFormat] = useState<CropOutputMime>('image/png');
  const [quality, setQuality] = useState(90);
  const [cropped, setCropped] = useState<CroppedResult | null>(null);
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

  function releaseUrl(url: string | undefined) {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  }

  async function refreshCroppedOutput(
    activeOrientedCanvas: HTMLCanvasElement,
    nextBox: CropBoxPercent,
    nextFormat: CropOutputMime,
    nextQuality: number,
  ) {
    const jobId = ++jobIdRef.current;
    setIsWorking(true);
    try {
      const res = await exportCroppedBlob(activeOrientedCanvas, nextBox, nextFormat, nextQuality);
      if (jobId !== jobIdRef.current) return;
      const nextUrl = trackUrl(res.blob);
      setCropped((prev) => {
        releaseUrl(prev?.url);
        return { blob: res.blob, url: nextUrl, width: res.width, height: res.height };
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to render cropped preview.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsWorking(false);
      }
    }
  }

  async function rebuildTransform(
    activeSource: LoadedSource,
    nextRotation: RotationDegrees,
    nextFlipH: boolean,
    nextFlipV: boolean,
    nextPreset: AspectPreset,
    nextFormat: CropOutputMime,
    nextQuality: number,
  ) {
    setError(null);
    const canvas = renderOrientedCanvas(
      activeSource.image,
      activeSource.naturalWidth,
      activeSource.naturalHeight,
      nextRotation,
      nextFlipH,
      nextFlipV,
    );
    const stageBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Stage render failed.'))), 'image/png');
    });
    const stageUrl = trackUrl(stageBlob);
    setOriented((prev) => {
      releaseUrl(prev?.url);
      return { canvas, url: stageUrl };
    });

    const fittedBox = fitCropBoxForAspect(canvas.width, canvas.height, nextPreset);
    setCropBox(fittedBox);
    await refreshCroppedOutput(canvas, fittedBox, nextFormat, nextQuality);
  }

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    setIsWorking(true);
    try {
      const loaded = await loadCropSource(file);
      const nextSource: LoadedSource = { file, ...loaded };
      setSource(nextSource);
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      await rebuildTransform(nextSource, 0, false, false, preset, format, quality);
    } catch (err) {
      setIsWorking(false);
      setError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  }

  function updateBox(partial: Partial<CropBoxPercent>) {
    if (!oriented) return;
    const clamped = clampCropBox(
      { ...cropBox, ...partial },
      oriented.canvas.width,
      oriented.canvas.height,
      preset,
    );
    setCropBox(clamped);
    void refreshCroppedOutput(oriented.canvas, clamped, format, quality);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      boxX: cropBox.x,
      boxY: cropBox.y,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current || !stageRef.current || !oriented) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const deltaXPercent = ((event.clientX - dragStartRef.current.pointerX) / rect.width) * 100;
    const deltaYPercent = ((event.clientY - dragStartRef.current.pointerY) / rect.height) * 100;

    const next = clampCropBox(
      {
        ...cropBox,
        x: dragStartRef.current.boxX + deltaXPercent,
        y: dragStartRef.current.boxY + deltaYPercent,
      },
      oriented.canvas.width,
      oriented.canvas.height,
      preset,
    );
    setCropBox(next);
  }

  function handlePointerUp() {
    if (!dragStartRef.current || !oriented) return;
    dragStartRef.current = null;
    void refreshCroppedOutput(oriented.canvas, cropBox, format, quality);
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseUrl(oriented?.url);
    releaseUrl(cropped?.url);
    setSource(null);
    setOriented(null);
    setCropped(null);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setPreset('free');
    setCropBox(DEFAULT_CROP_BOX);
    setFormat('image/png');
    setQuality(90);
    setError(null);
    setIsWorking(false);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop an image here to crop, rotate, or flip"
          hint="PNG, JPEG, or WebP · 100% browser-local"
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

        {source && oriented ? (
          <>
            {/* Aspect Presets + Transform Controls */}
            <OptionsBar>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Aspect ratio presets">
                <span className="mr-1 text-xs font-medium text-muted-foreground">Aspect:</span>
                {ASPECT_PRESETS.map((item) => (
                  <Button
                    key={item.value}
                    type="button"
                    size="sm"
                    variant={preset === item.value ? 'default' : 'outline'}
                    aria-pressed={preset === item.value}
                    onClick={() => {
                      setPreset(item.value);
                      const fitted = fitCropBoxForAspect(
                        oriented.canvas.width,
                        oriented.canvas.height,
                        item.value,
                      );
                      setCropBox(fitted);
                      void refreshCroppedOutput(oriented.canvas, fitted, format, quality);
                    }}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const nextRot = rotate90CounterClockwise(rotation);
                    setRotation(nextRot);
                    void rebuildTransform(source, nextRot, flipH, flipV, preset, format, quality);
                  }}
                >
                  <RotateCcw aria-hidden />
                  Rotate left
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const nextRot = rotate90Clockwise(rotation);
                    setRotation(nextRot);
                    void rebuildTransform(source, nextRot, flipH, flipV, preset, format, quality);
                  }}
                >
                  <RotateCw aria-hidden />
                  Rotate right
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={flipH ? 'default' : 'outline'}
                  aria-pressed={flipH}
                  onClick={() => {
                    const next = !flipH;
                    setFlipH(next);
                    void rebuildTransform(source, rotation, next, flipV, preset, format, quality);
                  }}
                >
                  {/* A vertical dashed line with a caret each side is the left-right mirror; lucide's FlipHorizontal2 alias draws the other one (troubleshooting #21c). */}
                  <CaretsToAxisDashedVertical aria-hidden />
                  Flip H
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={flipV ? 'default' : 'outline'}
                  aria-pressed={flipV}
                  onClick={() => {
                    const next = !flipV;
                    setFlipV(next);
                    void rebuildTransform(source, rotation, flipH, next, preset, format, quality);
                  }}
                >
                  <CaretsToAxisDashedHorizontal aria-hidden />
                  Flip V
                </Button>
              </div>
            </OptionsBar>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Interactive Crop Stage + Sliders */}
              <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">Crop Frame (drag box to pan)</span>
                  <span className="font-mono">
                    Oriented: {oriented.canvas.width} × {oriented.canvas.height} px
                  </span>
                </div>

                <div className="flex items-center justify-center rounded-md border bg-muted/30 p-3">
                  <div ref={stageRef} className="relative inline-block max-w-full select-none">
                    <img
                      src={oriented.url}
                      alt="Crop workspace"
                      draggable={false}
                      className="block max-h-80 max-w-full"
                    />
                    <div
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      style={{
                        left: `${cropBox.x}%`,
                        top: `${cropBox.y}%`,
                        width: `${cropBox.width}%`,
                        height: `${cropBox.height}%`,
                        boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
                      }}
                      className={cn(
                        'absolute cursor-move touch-none border-2 border-white ring-1 ring-black/40',
                      )}
                    />
                  </div>
                </div>

                {/* Fine-grained Keyboard-Accessible Crop Sliders */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <Label className="text-xs">Crop width</Label>
                      <span className="font-mono text-muted-foreground">
                        {Math.round(cropBox.width)}%
                      </span>
                    </div>
                    <Slider
                      aria-label="Crop width percentage"
                      min={5}
                      max={100}
                      step={1}
                      value={[Math.round(cropBox.width)]}
                      onValueChange={(v) => {
                        const width = v[0];
                        if (width !== undefined) updateBox({ width });
                      }}
                    />
                  </div>

                  {preset === 'free' && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex justify-between text-xs">
                        <Label className="text-xs">Crop height</Label>
                        <span className="font-mono text-muted-foreground">
                          {Math.round(cropBox.height)}%
                        </span>
                      </div>
                      <Slider
                        aria-label="Crop height percentage"
                        min={5}
                        max={100}
                        step={1}
                        value={[Math.round(cropBox.height)]}
                        onValueChange={(v) => {
                          const height = v[0];
                          if (height !== undefined) updateBox({ height });
                        }}
                      />
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <Label className="text-xs">Horizontal offset (X)</Label>
                      <span className="font-mono text-muted-foreground">
                        {Math.round(cropBox.x)}%
                      </span>
                    </div>
                    <Slider
                      aria-label="Horizontal crop offset"
                      min={0}
                      max={Math.max(0, Math.round(100 - cropBox.width))}
                      step={1}
                      value={[Math.round(cropBox.x)]}
                      onValueChange={(v) => {
                        const x = v[0];
                        if (x !== undefined) updateBox({ x });
                      }}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-xs">
                      <Label className="text-xs">Vertical offset (Y)</Label>
                      <span className="font-mono text-muted-foreground">
                        {Math.round(cropBox.y)}%
                      </span>
                    </div>
                    <Slider
                      aria-label="Vertical crop offset"
                      min={0}
                      max={Math.max(0, Math.round(100 - cropBox.height))}
                      step={1}
                      value={[Math.round(cropBox.y)]}
                      onValueChange={(v) => {
                        const y = v[0];
                        if (y !== undefined) updateBox({ y });
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Live Cropped Preview & Export */}
              <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-4">
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">Cropped Preview</h2>
                    {cropped && (
                      <span className="font-mono text-xs text-muted-foreground">
                        {cropped.width} × {cropped.height} px · {formatBytes(cropped.blob.size)}
                      </span>
                    )}
                  </div>

                  <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                    {cropped ? (
                      <img
                        src={cropped.url}
                        alt="Cropped result preview"
                        className="max-h-80 max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">Rendering preview…</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <SelectOption
                      label="Format"
                      value={format}
                      options={FORMAT_OPTIONS}
                      onValueChange={(nextFormat) => {
                        setFormat(nextFormat);
                        void refreshCroppedOutput(oriented.canvas, cropBox, nextFormat, quality);
                      }}
                      triggerClassName="w-28"
                    />

                    {format !== 'image/png' && (
                      <div className="flex w-36 flex-col gap-1">
                        <div className="flex justify-between text-xs">
                          <Label className="text-xs">Quality</Label>
                          <span className="font-mono text-muted-foreground">{quality}%</span>
                        </div>
                        <Slider
                          aria-label="Export quality"
                          min={10}
                          max={100}
                          step={1}
                          value={[quality]}
                          onValueChange={(vals) => {
                            const nextQ = vals[0];
                            if (nextQ !== undefined) {
                              setQuality(nextQ);
                              void refreshCroppedOutput(oriented.canvas, cropBox, format, nextQ);
                            }
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {cropped && (
                    <Button
                      type="button"
                      disabled={isWorking}
                      onClick={() =>
                        downloadBlob(
                          cropped.blob,
                          buildCroppedFilename(
                            source.file.name,
                            cropped.width,
                            cropped.height,
                            format,
                          ),
                        )
                      }
                    >
                      {isWorking ? (
                        <Loader2 className="animate-spin" aria-hidden />
                      ) : (
                        <Download aria-hidden />
                      )}
                      Download cropped image
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop an image above to open the interactive cropper and rotator.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
