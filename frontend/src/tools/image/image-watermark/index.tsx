import { AlertCircle, Download, ImageIcon, Loader2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { SelectOption, type SelectOptionItem } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { decodeImageFile, renderWatermarkedBlob, type LoadedImageAsset } from './canvas';
import {
  DEFAULT_WATERMARK_OPTIONS,
  buildWatermarkedFilename,
  type WatermarkExportMime,
  type WatermarkMode,
  type WatermarkOptions,
  type WatermarkPosition,
} from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const MODE_OPTIONS: readonly SelectOptionItem<WatermarkMode>[] = [
  { value: 'text', label: 'Text watermark' },
  { value: 'logo', label: 'Logo image overlay' },
];

const POSITION_OPTIONS: readonly SelectOptionItem<WatermarkPosition>[] = [
  { value: 'bottom-right', label: 'Bottom-Right' },
  { value: 'bottom-left', label: 'Bottom-Left' },
  { value: 'top-right', label: 'Top-Right' },
  { value: 'top-left', label: 'Top-Left' },
  { value: 'center', label: 'Center' },
  { value: 'tiled', label: 'Tiled Diagonal Grid' },
];

const FORMAT_OPTIONS: readonly SelectOptionItem<WatermarkExportMime>[] = [
  { value: 'image/png', label: 'PNG (.png)' },
  { value: 'image/jpeg', label: 'JPEG (.jpg)' },
  { value: 'image/webp', label: 'WebP (.webp)' },
];

interface OutputPreview {
  blob: Blob;
  url: string;
}

export default function ImageWatermarkTool() {
  const textInputId = useId();
  const colorPickerId = useId();

  const urlsRef = useRef<Set<string>>(new Set());
  const jobIdRef = useRef(0);

  const [baseName, setBaseName] = useState('photo.png');
  const [basePhoto, setBasePhoto] = useState<LoadedImageAsset | null>(null);
  const [logoAsset, setLogoAsset] = useState<LoadedImageAsset | null>(null);
  const [logoName, setLogoName] = useState<string | null>(null);
  const [options, setOptions] = useState<WatermarkOptions>(DEFAULT_WATERMARK_OPTIONS);
  const [output, setOutput] = useState<OutputPreview | null>(null);
  const [isRendering, setIsRendering] = useState(false);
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

  async function refreshWatermark(
    activeBase: LoadedImageAsset,
    activeLogo: LoadedImageAsset | null,
    nextOptions: WatermarkOptions,
  ) {
    const jobId = ++jobIdRef.current;
    setIsRendering(true);
    setError(null);

    try {
      const blob = await renderWatermarkedBlob(activeBase, activeLogo, nextOptions);
      if (jobId !== jobIdRef.current) return;
      const url = trackUrl(blob);
      setOutput((prev) => {
        releaseUrl(prev?.url);
        return { blob, url };
      });
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to render watermark.');
    } finally {
      if (jobId === jobIdRef.current) {
        setIsRendering(false);
      }
    }
  }

  async function handleBasePhotoSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    setIsRendering(true);
    try {
      const decoded = await decodeImageFile(file);
      setBaseName(file.name);
      setBasePhoto(decoded);
      await refreshWatermark(decoded, logoAsset, options);
    } catch (err) {
      setIsRendering(false);
      setError(err instanceof Error ? err.message : 'Unable to decode base photo.');
    }
  }

  async function handleLogoSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    try {
      const decoded = await decodeImageFile(file);
      setLogoAsset(decoded);
      setLogoName(file.name);
      const nextOpts: WatermarkOptions = { ...options, mode: 'logo' };
      setOptions(nextOpts);
      if (basePhoto) {
        await refreshWatermark(basePhoto, decoded, nextOpts);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decode logo image.');
    }
  }

  function updateOptions(nextOptions: WatermarkOptions) {
    setOptions(nextOptions);
    if (basePhoto) {
      void refreshWatermark(basePhoto, logoAsset, nextOptions);
    }
  }

  function handleReset() {
    jobIdRef.current += 1;
    releaseUrl(output?.url);
    setBasePhoto(null);
    setLogoAsset(null);
    setLogoName(null);
    setOutput(null);
    setOptions(DEFAULT_WATERMARK_OPTIONS);
    setError(null);
    setIsRendering(false);
  }

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleBasePhotoSelected(files)}
          label="Drop a base photo here to apply a text or logo watermark"
          hint="Full-resolution Canvas rendering — never uploaded"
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

        {basePhoto ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_1fr]">
            {/* Left Controls */}
            <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
              <SelectOption
                label="Type"
                value={options.mode}
                options={MODE_OPTIONS}
                onValueChange={(mode) => updateOptions({ ...options, mode })}
                triggerClassName="w-48"
              />

              <SelectOption
                label="Position"
                value={options.position}
                options={POSITION_OPTIONS}
                onValueChange={(position) => {
                  const defaultAngle =
                    position === 'tiled' && options.rotationDeg === 0
                      ? -25
                      : options.rotationDeg;
                  updateOptions({ ...options, position, rotationDeg: defaultAngle });
                }}
                triggerClassName="w-48"
              />

              {options.mode === 'text' ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={textInputId} className="text-xs text-muted-foreground">
                      Watermark text
                    </Label>
                    <Input
                      id={textInputId}
                      value={options.text}
                      onChange={(e) => updateOptions({ ...options, text: e.target.value })}
                      placeholder="© Confidential"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Label htmlFor={colorPickerId} className="text-xs text-muted-foreground">
                        Color
                      </Label>
                      <input
                        id={colorPickerId}
                        type="color"
                        value={options.color}
                        onChange={(e) => updateOptions({ ...options, color: e.target.value })}
                        aria-label="Watermark text color"
                        className="h-8 w-11 cursor-pointer rounded border bg-transparent p-0.5"
                      />
                    </div>
                    <ToggleOption
                      label="Drop shadow"
                      checked={options.dropShadow}
                      onCheckedChange={(dropShadow) => updateOptions({ ...options, dropShadow })}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <FileDropzone
                    accept="image/png,image/svg+xml,image/webp,.png,.svg,.webp"
                    maxSizeBytes={10 * 1024 * 1024}
                    onFilesSelected={(files) => void handleLogoSelected(files)}
                    label={logoName ? `Logo: ${logoName}` : 'Drop logo PNG / SVG'}
                    hint="Transparent PNG or SVG recommended"
                    className="py-5"
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <Label className="text-xs">Opacity</Label>
                  <span className="font-mono text-muted-foreground">{options.opacity}%</span>
                </div>
                <Slider
                  aria-label="Watermark opacity"
                  min={5}
                  max={100}
                  step={1}
                  value={[options.opacity]}
                  onValueChange={(v) => {
                    const opacity = v[0];
                    if (opacity !== undefined) updateOptions({ ...options, opacity });
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <Label className="text-xs">Size</Label>
                  <span className="font-mono text-muted-foreground">{options.sizePercent}%</span>
                </div>
                <Slider
                  aria-label="Watermark relative size"
                  min={2}
                  max={30}
                  step={1}
                  value={[options.sizePercent]}
                  onValueChange={(v) => {
                    const sizePercent = v[0];
                    if (sizePercent !== undefined) updateOptions({ ...options, sizePercent });
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs">
                  <Label className="text-xs">Rotation</Label>
                  <span className="font-mono text-muted-foreground">{options.rotationDeg}°</span>
                </div>
                <Slider
                  aria-label="Watermark rotation angle"
                  min={-90}
                  max={90}
                  step={1}
                  value={[options.rotationDeg]}
                  onValueChange={(v) => {
                    const rotationDeg = v[0];
                    if (rotationDeg !== undefined) updateOptions({ ...options, rotationDeg });
                  }}
                />
              </div>

              <div className="border-t pt-3">
                <SelectOption
                  label="Export format"
                  value={options.outputMime}
                  options={FORMAT_OPTIONS}
                  onValueChange={(outputMime) => updateOptions({ ...options, outputMime })}
                  triggerClassName="w-40"
                />
              </div>
            </div>

            {/* Right Live Preview + Download */}
            <div className="flex flex-col justify-between gap-4 rounded-lg border bg-card p-4">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Live Watermark Preview</h2>
                  <span className="font-mono text-xs text-muted-foreground">
                    {basePhoto.width} × {basePhoto.height} px
                    {output ? ` · ${formatBytes(output.blob.size)}` : ''}
                  </span>
                </div>

                <div className="flex min-h-80 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                  {output ? (
                    <img
                      src={output.url}
                      alt="Watermarked preview"
                      className="max-h-[28rem] max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground">Rendering preview…</span>
                  )}
                </div>
              </div>

              {output && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    disabled={isRendering}
                    onClick={() =>
                      downloadBlob(
                        output.blob,
                        buildWatermarkedFilename(baseName, options.outputMime),
                      )
                    }
                  >
                    {isRendering ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : (
                      <Download aria-hidden />
                    )}
                    Download watermarked image
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop a photo above to configure text or logo watermarks.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
