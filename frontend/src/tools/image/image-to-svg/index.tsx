import { Download, Loader2, Square, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CopyButton } from '@/components/tool-kit/CopyButton';
import { FileDropzone } from '@/components/tool-kit/FileDropzone';
import { OptionsBar } from '@/components/tool-kit/OptionsBar';
import { SelectOption } from '@/components/tool-kit/SelectOption';
import { ToggleOption } from '@/components/tool-kit/ToggleOption';
import { ToolPageShell } from '@/components/tool-kit/ToolPageShell';
import { Button } from '@/components/ui/button';
import { downloadText } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { buildTracerOptions, COLOR_OPTIONS, DEFAULT_SETTINGS, type Detail, MAX_DIMENSION_OPTIONS, MAX_FILE_BYTES, percentChange, svgFileName, svgStats, targetSize, type TraceSettings } from './logic';
import { toolMeta } from './meta';
import type { TraceRequest, TraceResponse } from './worker';

const TRACE_TIMEOUT_MS = 60_000;

interface Source {
  name: string;
  size: number;
  url: string;
  width: number;
  height: number;
  file: File;
}

export default function ImageToSvgTool() {
  const [source, setSource] = useState<Source | null>(null);
  const [settings, setSettings] = useState<TraceSettings>(DEFAULT_SETTINGS);
  const [svg, setSvg] = useState<string | null>(null);
  const [svgUrl, setSvgUrl] = useState<string | null>(null);
  const [tracing, setTracing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const urlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      clearTimeout(timeoutRef.current);
      workerRef.current?.terminate();
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const makeUrl = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urlsRef.current.add(url);
    return url;
  };
  const dropUrl = (url: string | null) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  };

  const stopWorker = () => {
    clearTimeout(timeoutRef.current);
    workerRef.current?.terminate();
    workerRef.current = null;
    requestId.current += 1;
    setTracing(false);
  };

  const onFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      const next: Source = { name: file.name, size: file.size, url: makeUrl(file), width: bitmap.width, height: bitmap.height, file };
      bitmap.close();
      stopWorker();
      dropUrl(source?.url ?? null);
      dropUrl(svgUrl);
      setSvg(null);
      setSvgUrl(null);
      setSource(next);
    } catch {
      setError(`${file.name}: this image could not be decoded.`);
    }
  };

  const trace = async () => {
    if (!source) return;
    stopWorker();
    setError(null);
    setTracing(true);
    const size = targetSize(source.width, source.height, settings.maxDimension);
    let pixels: ImageData;
    try {
      const bitmap = await createImageBitmap(source.file, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' });
      const canvas = new OffscreenCanvas(size.width, size.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      pixels = ctx.getImageData(0, 0, size.width, size.height);
    } catch {
      setTracing(false);
      setError('The image could not be prepared for tracing.');
      return;
    }
    const id = ++requestId.current;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<TraceResponse>) => {
      if (event.data.id !== requestId.current) return;
      clearTimeout(timeoutRef.current);
      worker.terminate();
      workerRef.current = null;
      setTracing(false);
      if (event.data.svg === null) {
        setError(`Tracing failed: ${event.data.error}`);
        return;
      }
      const output = event.data.svg;
      setSvg(output);
      setSvgUrl((old) => {
        dropUrl(old);
        return makeUrl(new Blob([output], { type: 'image/svg+xml' }));
      });
    };
    worker.onerror = (event) => {
      if (requestId.current !== id) return;
      stopWorker();
      // Fires when the worker script itself fails to load or crashes (tracing errors are reported via onmessage).
      setError(`The background worker failed to start${event.message ? ` (${event.message})` : ''}. Reload the page and try again.`);
    };
    const request: TraceRequest = { id, width: size.width, height: size.height, buffer: pixels.data.buffer as ArrayBuffer, options: buildTracerOptions(settings) };
    worker.postMessage(request, [request.buffer]);
    timeoutRef.current = setTimeout(() => {
      if (requestId.current !== id) return;
      stopWorker();
      setError(`Tracing took longer than ${TRACE_TIMEOUT_MS / 1000}s and was stopped. Try fewer colors, lower detail or a smaller max size.`);
    }, TRACE_TIMEOUT_MS);
  };

  const set = (patch: Partial<TraceSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const stats = svg ? svgStats(svg) : null;
  const traced = source ? targetSize(source.width, source.height, settings.maxDimension) : null;

  const reset = () => {
    stopWorker();
    dropUrl(source?.url ?? null);
    dropUrl(svgUrl);
    setSource(null);
    setSvg(null);
    setSvgUrl(null);
    setSettings(DEFAULT_SETTINGS);
    setError(null);
  };

  return (
    <ToolPageShell meta={toolMeta} onReset={reset}>
      <FileDropzone accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" maxSizeBytes={MAX_FILE_BYTES} onFilesSelected={(files) => void onFile(files)} label="Drop an image to vectorize" hint="PNG, JPEG, WebP, GIF or BMP · up to 20 MB · logos and icons work best" />

      <OptionsBar>
        <SelectOption label="Colors" value={String(settings.colors)} options={COLOR_OPTIONS.map((c) => ({ value: String(c), label: String(c) }))} onValueChange={(v) => set({ colors: Number(v) })} triggerClassName="w-20" />
        <SelectOption
          label="Detail"
          value={settings.detail}
          options={[
            { value: 'low', label: 'Low (smooth)' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High (precise)' },
          ]}
          onValueChange={(detail: Detail) => set({ detail })}
          triggerClassName="w-36"
        />
        <SelectOption
          label="Smoothing"
          value={String(settings.smoothing)}
          options={[
            { value: '0', label: 'Off' },
            { value: '2', label: 'Light' },
            { value: '5', label: 'Strong' },
          ]}
          onValueChange={(v) => set({ smoothing: Number(v) as 0 | 2 | 5 })}
          triggerClassName="w-24"
        />
        <SelectOption label="Max size" value={String(settings.maxDimension)} options={MAX_DIMENSION_OPTIONS.map((d) => ({ value: String(d), label: `${d}px` }))} onValueChange={(v) => set({ maxDimension: Number(v) })} triggerClassName="w-24" />
        <ToggleOption label="Outlines" checked={settings.outlines} onCheckedChange={(outlines) => set({ outlines })} hint="Closes hairline gaps" />
        {tracing ? (
          <Button variant="outline" onClick={stopWorker}>
            <Square aria-hidden />
            Stop
          </Button>
        ) : (
          <Button onClick={() => void trace()} disabled={!source}>
            <Wand2 aria-hidden />
            Vectorize
          </Button>
        )}
      </OptionsBar>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {source && (
        <div className="grid gap-4 md:grid-cols-2">
          <figure className="flex flex-col gap-2">
            <figcaption className="text-sm font-medium">
              Original <span className="font-normal text-muted-foreground">· {source.width}×{source.height} · {formatBytes(source.size)}</span>
            </figcaption>
            <div className="flex min-h-56 items-center justify-center rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-2">
              <img src={source.url} alt={`Original: ${source.name}`} className="max-h-96 max-w-full object-contain" />
            </div>
          </figure>
          <figure className="flex flex-col gap-2">
            <figcaption className="text-sm font-medium" role="status">
              SVG
              {stats && (
                <span className="font-normal text-muted-foreground">
                  {' '}
                  · {formatBytes(stats.bytes)} ({percentChange(source.size, stats.bytes)}) · {stats.paths.toLocaleString()} paths · {stats.colors} colors
                </span>
              )}
              {traced && traced.scale < 1 && !stats && <span className="font-normal text-muted-foreground"> · will trace at {traced.width}×{traced.height}</span>}
            </figcaption>
            <div className="flex min-h-56 items-center justify-center rounded-md border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-2">
              {tracing ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Tracing…
                </p>
              ) : svgUrl ? (
                <img src={svgUrl} alt="Vectorized SVG preview" className="max-h-96 max-w-full object-contain" />
              ) : (
                <p className="text-sm text-muted-foreground">Choose settings and press Vectorize.</p>
              )}
            </div>
            {svg && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => downloadText(svg, svgFileName(source.name), 'image/svg+xml')}>
                  <Download aria-hidden />
                  Download SVG
                </Button>
                <CopyButton value={svg} label="Copy SVG code" successMessage="SVG copied" />
              </div>
            )}
          </figure>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Tracing runs locally in a background worker. Flat-color art (logos, icons, illustrations) converts cleanly; photos produce large, posterized SVGs — use fewer colors and
        smoothing for them.
      </p>
    </ToolPageShell>
  );
}
