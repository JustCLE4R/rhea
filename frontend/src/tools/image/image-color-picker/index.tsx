import { AlertCircle, Check, ImageIcon, Pipette } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { toast } from 'sonner';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { cn } from '@/lib/utils';
import {
  buildPixelSampler,
  sampleLoupeGrid,
  samplePixelAt,
  type PixelSamplerBuffer,
} from './canvas';
import type { SampledColor } from './logic';
import { toolMeta } from './meta';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const LOUPE_RADIUS = 3; // 7×7 grid

interface HoverState {
  pxX: number;
  pxY: number;
  color: SampledColor;
  grid: string[];
}

export default function ImageColorPickerTool() {
  const urlsRef = useRef<Set<string>>(new Set());
  const imgRef = useRef<HTMLImageElement>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sampler, setSampler] = useState<PixelSamplerBuffer | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [pinned, setPinned] = useState<SampledColor | null>(null);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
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

  function releaseUrl(url: string | null) {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  }

  async function handleFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);

    try {
      const built = await buildPixelSampler(file);
      const nextUrl = URL.createObjectURL(file);
      urlsRef.current.add(nextUrl);

      setPreviewUrl((prev) => {
        releaseUrl(prev);
        return nextUrl;
      });
      setSampler(built);
      setHover(null);
      setPinned(built.dominantPalette[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  }

  function resolveImageCoords(event: MouseEvent<HTMLImageElement>): { x: number; y: number } | null {
    if (!sampler || !imgRef.current) return null;
    const rect = imgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const relX = (event.clientX - rect.left) / rect.width;
    const relY = (event.clientY - rect.top) / rect.height;
    return {
      x: Math.min(sampler.width - 1, Math.max(0, Math.floor(relX * sampler.width))),
      y: Math.min(sampler.height - 1, Math.max(0, Math.floor(relY * sampler.height))),
    };
  }

  function handleMouseMove(event: MouseEvent<HTMLImageElement>) {
    if (!sampler) return;
    const coords = resolveImageCoords(event);
    if (!coords) return;
    setHover({
      pxX: coords.x,
      pxY: coords.y,
      color: samplePixelAt(sampler, coords.x, coords.y),
      grid: sampleLoupeGrid(sampler, coords.x, coords.y, LOUPE_RADIUS),
    });
  }

  function handleImageClick(event: MouseEvent<HTMLImageElement>) {
    if (!sampler) return;
    const coords = resolveImageCoords(event);
    if (!coords) return;
    const picked = samplePixelAt(sampler, coords.x, coords.y);
    setPinned(picked);
  }

  async function handleSwatchClick(color: SampledColor) {
    setPinned(color);
    try {
      await navigator.clipboard.writeText(color.hex);
      setCopiedHex(color.hex);
      toast.success(`Copied ${color.hex}`);
      setTimeout(() => {
        setCopiedHex((prev) => (prev === color.hex ? null : prev));
      }, 1200);
    } catch {
      toast.error('Could not copy to clipboard.');
    }
  }

  function handleReset() {
    releaseUrl(previewUrl);
    setPreviewUrl(null);
    setSampler(null);
    setHover(null);
    setPinned(null);
    setError(null);
  }

  const activeColor = pinned ?? hover?.color ?? null;
  const loupeSide = LOUPE_RADIUS * 2 + 1;

  return (
    <ToolPageShell meta={toolMeta} onReset={handleReset}>
      <div className="flex flex-col gap-6">
        <FileDropzone
          accept="image/*,.svg"
          maxSizeBytes={MAX_IMAGE_BYTES}
          onFilesSelected={(files) => void handleFilesSelected(files)}
          label="Drop an image here to sample pixel colors and extract its dominant palette"
          hint="PNG, JPEG, WebP, GIF, BMP, or SVG · Hover to magnify, click to pin"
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

        {sampler && previewUrl ? (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_22rem]">
              {/* Interactive Sampling Canvas Stage */}
              <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Pipette className="size-3.5" aria-hidden />
                    Click any pixel to pin its color
                  </span>
                  <span className="font-mono">
                    {sampler.naturalWidth} × {sampler.naturalHeight} px
                    {hover ? ` · (${hover.pxX}, ${hover.pxY})` : ''}
                  </span>
                </div>

                <div className="flex min-h-72 items-center justify-center overflow-hidden rounded-md border bg-muted/30 p-3">
                  <img
                    ref={imgRef}
                    src={previewUrl}
                    alt="Interactive pixel color sampler"
                    onMouseMove={handleMouseMove}
                    onMouseLeave={() => setHover(null)}
                    onClick={handleImageClick}
                    className="max-h-[28rem] max-w-full cursor-crosshair object-contain select-none"
                  />
                </div>
              </div>

              {/* Zoomed Loupe + Pinned Color Inspector */}
              <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Magnified Pixel Loupe</h2>
                  {hover && (
                    <span className="font-mono text-xs text-muted-foreground">
                      Live: {hover.color.hex}
                    </span>
                  )}
                </div>

                {/* 7×7 Zoomed Loupe Grid */}
                <div className="flex items-center gap-4">
                  <div
                    className="grid size-28 shrink-0 overflow-hidden rounded-lg border shadow-xs"
                    style={{ gridTemplateColumns: `repeat(${loupeSide}, minmax(0, 1fr))` }}
                    aria-hidden
                  >
                    {(hover?.grid ??
                      Array.from({ length: loupeSide * loupeSide }, () => activeColor?.hex ?? '#e2e8f0')
                    ).map((hex, idx) => {
                      const isCenter = idx === Math.floor((loupeSide * loupeSide) / 2);
                      return (
                        <div
                          key={idx}
                          style={{ backgroundColor: hex }}
                          className={cn(
                            'border-[0.5px] border-black/10',
                            isCenter && 'ring-2 ring-white ring-inset',
                          )}
                        />
                      );
                    })}
                  </div>

                  {activeColor && (
                    <div
                      className="flex h-28 flex-1 flex-col justify-between rounded-lg border p-3 shadow-xs"
                      style={{
                        backgroundColor: activeColor.hex,
                        color: activeColor.isLight ? '#0f172a' : '#f8fafc',
                      }}
                    >
                      <span className="text-[11px] font-semibold uppercase opacity-85">
                        Pinned Sample
                      </span>
                      <span className="font-mono text-base font-bold">{activeColor.hex}</span>
                    </div>
                  )}
                </div>

                {/* Copyable Color Values */}
                {activeColor && (
                  <div className="flex flex-col gap-2">
                    {[
                      { label: 'HEX', value: activeColor.hex },
                      { label: 'RGB', value: activeColor.rgbCss },
                      { label: 'HSL', value: activeColor.hslCss },
                    ].map((fmt) => (
                      <div
                        key={fmt.label}
                        className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            {fmt.label}
                          </div>
                          <div className="truncate font-mono text-xs">{fmt.value}</div>
                        </div>
                        <CopyButton value={fmt.value} variant="ghost" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Dominant Palette Section */}
            <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">
                    Dominant Palette ({sampler.dominantPalette.length} colors)
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Extracted via Median-Cut quantization. Click any swatch to copy and inspect.
                  </p>
                </div>
                <CopyButton
                  value={sampler.dominantPalette.map((s) => s.hex).join(', ')}
                  label="Copy all HEX"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {sampler.dominantPalette.map((swatch) => {
                  const isCopied = copiedHex === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => void handleSwatchClick(swatch)}
                      style={{
                        backgroundColor: swatch.hex,
                        color: swatch.isLight ? '#0f172a' : '#f8fafc',
                      }}
                      aria-label={`Copy dominant color ${swatch.hex} (${swatch.percentage}%)`}
                      className="flex h-24 flex-col justify-between rounded-lg border p-2.5 text-left shadow-xs transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="flex items-center justify-between text-[11px] font-medium opacity-90">
                        <span>{swatch.percentage}%</span>
                        {isCopied && <Check className="size-3.5" aria-hidden />}
                      </span>
                      <span className="font-mono text-xs font-semibold">{swatch.hex}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/20 py-10 text-sm text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
            <span>Drop an image above to sample pixels and extract dominant colors.</span>
          </div>
        )}
      </div>
    </ToolPageShell>
  );
}
