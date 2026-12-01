import { AlertTriangle, Crop, Download, Loader2, RotateCcw } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { ASPECT_PRESETS, type AspectPreset, correctedFileName, defaultQuad, isConvexQuad, outputSize, type Quad, type Sampling, warpPerspective } from './logic';
import { toolMeta } from './meta';

const MAX_INPUT_PIXELS = 30_000_000;
const CORNER_NAMES = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'] as const;

interface Source {
  name: string;
  url: string;
  width: number;
  height: number;
  pixels: ImageData;
}

export default function ImagePerspectiveCorrectorTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [aspect, setAspect] = useState<AspectPreset>('auto');
  const [sampling, setSampling] = useState<Sampling>('bilinear');
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [quality, setQuality] = useState('0.92');
  const [result, setResult] = useState<{ url: string; blob: Blob; width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);
  const urls = useRef<Set<string>>(new Set());

  useEffect(() => {
    const owned = urls.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  const own = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    return url;
  };
  const drop = (url: string | undefined) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };

  const onFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > MAX_INPUT_PIXELS) {
        bitmap.close();
        setError(`${file.name}: images larger than ${MAX_INPUT_PIXELS / 1_000_000} megapixels are not supported.`);
        return;
      }
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no context');
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const next: Source = { name: file.name, url: own(file), width: bitmap.width, height: bitmap.height, pixels };
      bitmap.close();
      drop(source?.url);
      drop(result?.url);
      setResult(null);
      setSource(next);
      setQuad(defaultQuad(next.width, next.height));
    } catch {
      setError(`${file.name}: this image could not be decoded.`);
    }
  };

  /** Converts a pointer position to image coordinates using the overlay's on-screen box. */
  const toImagePoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !source) return null;
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.min(source.width, Math.max(0, ((clientX - rect.left) / rect.width) * source.width)),
      y: Math.min(source.height, Math.max(0, ((clientY - rect.top) / rect.height) * source.height)),
    };
  };

  const moveCorner = (index: number, point: { x: number; y: number }) =>
    setQuad((q) => {
      if (!q) return q;
      const next = [...q] as Quad;
      next[index] = point;
      return next;
    });

  const onHandleDown = (index: number) => (event: ReactPointerEvent<SVGCircleElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = index;
  };
  const onHandleMove = (event: ReactPointerEvent<SVGCircleElement>) => {
    if (dragging.current === null) return;
    const point = toImagePoint(event.clientX, event.clientY);
    if (point) moveCorner(dragging.current, point);
  };
  const onHandleKey = (index: number) => (event: KeyboardEvent<SVGCircleElement>) => {
    if (!source || !quad) return;
    const step = (event.shiftKey ? 0.02 : 0.002) * Math.max(source.width, source.height);
    const deltas: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    const corner = quad[index];
    if (!corner) return;
    moveCorner(index, { x: Math.min(source.width, Math.max(0, corner.x + delta[0])), y: Math.min(source.height, Math.max(0, corner.y + delta[1])) });
  };

  const convex = quad ? isConvexQuad(quad) : false;
  const size = quad ? outputSize(quad, aspect) : null;

  const apply = async () => {
    if (!source || !quad || !size || !convex) return;
    setBusy(true);
    setError(null);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))); // let the spinner paint
    try {
      const data = warpPerspective({ width: source.width, height: source.height, data: source.pixels.data }, quad, size.width, size.height, sampling);
      if (!data) throw new Error('degenerate');
      const canvas = new OffscreenCanvas(size.width, size.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no context');
      if (format === 'jpeg') {
        ctx.fillStyle = '#ffffff'; // JPEG has no transparency
        ctx.fillRect(0, 0, size.width, size.height);
        const layer = new OffscreenCanvas(size.width, size.height);
        layer.getContext('2d')?.putImageData(new ImageData(data, size.width, size.height), 0, 0);
        ctx.drawImage(layer, 0, 0);
      } else {
        ctx.putImageData(new ImageData(data, size.width, size.height), 0, 0);
      }
      const blob = await canvas.convertToBlob(format === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: Number(quality) });
      drop(result?.url);
      setResult({ url: own(blob), blob, width: size.width, height: size.height });
    } catch {
      setError('The image could not be corrected. Check that the four corners form a proper quadrilateral.');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    drop(source?.url);
    drop(result?.url);
    setSource(null);
    setQuad(null);
    setAspect('auto');
    setSampling('bilinear');
    setFormat('png');
    setQuality('0.92');
    setResult(null);
    setError(null);
  };

  const handleRadius = source ? Math.max(source.width, source.height) * 0.014 : 8;

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <FileDropzone accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" maxSizeBytes={50 * 1024 * 1024} onFilesSelected={(files) => void onFile(files)} label="Drop a photo of a document, whiteboard, screen or sign" hint="Processed locally · PNG, JPEG, WebP" />

      {source && quad && (
        <>
          <OptionsBar>
            <SelectOption label="Output shape" value={aspect} options={ASPECT_PRESETS.map(({ value, label }) => ({ value, label }))} onValueChange={setAspect} triggerClassName="w-52" />
            <SelectOption
              label="Sampling"
              value={sampling}
              options={[
                { value: 'bilinear', label: 'Smooth (bilinear)' },
                { value: 'nearest', label: 'Sharp (nearest)' },
              ]}
              onValueChange={setSampling}
              triggerClassName="w-40"
            />
            <SelectOption
              label="Format"
              value={format}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'jpeg', label: 'JPEG' },
              ]}
              onValueChange={setFormat}
              triggerClassName="w-24"
            />
            <SelectOption
              label="Quality"
              value={quality}
              options={[
                { value: '0.8', label: '80%' },
                { value: '0.92', label: '92%' },
                { value: '1', label: '100%' },
              ]}
              onValueChange={setQuality}
              disabled={format !== 'jpeg'}
              triggerClassName="w-24"
            />
          </OptionsBar>

          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Select corners" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium">
                  1. Drag the corners onto the edges <span className="font-normal text-muted-foreground">· {source.width}×{source.height}</span>
                </h2>
                <Button variant="ghost" size="sm" onClick={() => setQuad(defaultQuad(source.width, source.height))}>
                  <RotateCcw aria-hidden />
                  Reset corners
                </Button>
              </div>
              <div className="relative overflow-hidden rounded-md border bg-muted/30">
                <img src={source.url} alt={`Source image: ${source.name}`} className="block w-full select-none" draggable={false} />
                <svg ref={svgRef} viewBox={`0 0 ${source.width} ${source.height}`} className="absolute inset-0 size-full touch-none" role="group" aria-label="Corner handles">
                  <polygon points={quad.map((p) => `${p.x},${p.y}`).join(' ')} className={convex ? 'fill-primary/15 stroke-primary' : 'fill-destructive/15 stroke-destructive'} strokeWidth={handleRadius * 0.25} />
                  {quad.map((corner, index) => (
                    <circle
                      key={CORNER_NAMES[index]}
                      cx={corner.x}
                      cy={corner.y}
                      r={handleRadius}
                      tabIndex={0}
                      role="button"
                      aria-label={`${CORNER_NAMES[index]} corner at ${Math.round(corner.x)}, ${Math.round(corner.y)}. Use arrow keys to move; hold Shift for larger steps.`}
                      className="cursor-grab fill-background stroke-primary outline-none focus-visible:fill-primary"
                      strokeWidth={handleRadius * 0.3}
                      onPointerDown={onHandleDown(index)}
                      onPointerMove={onHandleMove}
                      onPointerUp={() => (dragging.current = null)}
                      onKeyDown={onHandleKey(index)}
                    />
                  ))}
                </svg>
              </div>
              {!convex && (
                <p role="alert" className="flex gap-2 text-sm text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  The corners cross or overlap. Place them clockwise from the top-left.
                </p>
              )}
              <Button onClick={() => void apply()} disabled={!convex || busy} className="w-fit">
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Crop aria-hidden />}
                Correct perspective{size ? ` (${size.width}×${size.height})` : ''}
              </Button>
            </section>

            <section aria-label="Result" className="flex flex-col gap-2">
              <h2 className="text-sm font-medium" role="status">
                2. Result
                {result && (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {result.width}×{result.height} · {formatBytes(result.blob.size)}
                  </span>
                )}
              </h2>
              <div className="flex min-h-64 items-center justify-center rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-2">
                {result ? <img src={result.url} alt="Perspective-corrected result" className="max-h-[36rem] max-w-full object-contain" /> : <p className="text-sm text-muted-foreground">The flattened image appears here.</p>}
              </div>
              {result && (
                <Button variant="outline" className="w-fit" onClick={() => downloadBlob(result.blob, correctedFileName(source.name, format))}>
                  <Download aria-hidden />
                  Download {format.toUpperCase()}
                </Button>
              )}
            </section>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">Everything runs in your browser; the image is never uploaded.</p>
    </ToolPageShell>
  );
}
