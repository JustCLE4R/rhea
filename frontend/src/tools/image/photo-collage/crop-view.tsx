// Photo Collage: the crop view. The photo moves under a fixed window that shows the crop; what is cut
// away is dimmed. Dragging pans, the wheel, the slider and + / − zoom, the presets re-cut the photo to
// a shape, and the crop box can be typed in photo pixels (the keyboard-only way to trim, D72). Edits go to
// a draft; Done commits it as one undo step, Cancel (or Escape) drops it.
import { Minus, Plus } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import { drawCropView } from './canvas';
import { CROP_ASPECTS, cropViewLayout, maxZoomLevel, zoomLevel } from './crop';
import { LabeledNumber } from './fields';
import { panLayerCrop, resetLayerCrop, setLayerAspect, setLayerCropRect, zoomLayerCrop, type PhotoLayer } from './logic';
import type { StoredPicture } from './store';

const KEY_PAN = 8;
const KEY_PAN_BIG = 32;
const WHEEL_SPEED = 0.0015;
const ZOOM_STEP = 1.1;
const MIN_ZOOM_DISPLAY = 1;

export interface CropViewProps {
  layer: PhotoLayer;
  picture: StoredPicture | undefined;
  onApply: (layer: PhotoLayer) => void;
  onCancel: () => void;
}

export function CropView({ layer, picture, onApply, onCancel }: CropViewProps) {
  const [draft, setDraft] = useState(layer);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const source = draft.source;
  const crop = draft.crop;
  const layout = cropViewLayout(source, crop, viewport);
  const zoom = zoomLevel(crop, source);
  const maxZoom = maxZoomLevel(crop, source);
  const changed = draft.width !== layer.width || JSON.stringify(draft.crop) !== JSON.stringify(layer.crop);

  // The view opens with the keys ready: the focus moves here, which also brings it on screen.
  useEffect(() => {
    viewportRef.current?.focus();
  }, []);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const update = () => setViewport({ width: node.clientWidth, height: node.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !picture || viewport.width === 0 || viewport.height === 0) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(viewport.width * ratio);
    const height = Math.round(viewport.height * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    drawCropView(context, picture.bitmap, cropViewLayout(source, crop, viewport), viewport, ratio);
  }, [picture, source, crop, viewport]);

  const zoomBy = (factor: number, anchor?: { x: number; y: number }) => setDraft((current) => zoomLayerCrop(current, zoomLevel(current.crop, current.source) * factor, anchor));
  const onWheel = useEffectEvent((event: WheelEvent) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const { window: box } = layout;
    const anchor = rect && box.width > 0 && box.height > 0 ? { x: (event.clientX - rect.left - box.x) / box.width, y: (event.clientY - rect.top - box.y) / box.height } : undefined;
    zoomBy(Math.exp(-event.deltaY * WHEEL_SPEED), anchor);
  });
  // A wheel listener must not be passive, or the page would scroll while the photo zooms.
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const handler = (event: WheelEvent) => {
      event.preventDefault();
      onWheel(event);
    };
    node.addEventListener('wheel', handler, { passive: false });
    return () => node.removeEventListener('wheel', handler);
  }, []);

  const panByScreen = (dx: number, dy: number) => {
    if (layout.scale > 0) setDraft((current) => panLayerCrop(current, -dx / layout.scale, -dy / layout.scale));
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone: the drag ends on its own.
    }
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    panByScreen(event.clientX - drag.x, event.clientY - drag.y);
    drag.x = event.clientX;
    drag.y = event.clientY;
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };
  const onViewportKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? KEY_PAN_BIG : KEY_PAN;
    // The photo follows the arrow, as it follows a drag.
    const pans: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const pan = pans[event.key];
    if (pan) {
      event.preventDefault();
      panByScreen(pan[0], pan[1]);
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (changed) onApply(draft);
      else onCancel();
    }
  };

  if (!picture) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border p-4" role="alert">
        <p className="text-sm">This photo is no longer in memory, so it cannot be cropped. Remove it and add it again.</p>
        <div>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  const ratio = crop.width / crop.height;
  return (
    <div
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Crop “{layer.name}”</h3>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={() => onApply(draft)} disabled={!changed}>
            Done
          </Button>
        </div>
      </div>

      <div
        ref={viewportRef}
        role="group"
        tabIndex={0}
        aria-label="Crop view. Drag to move the photo under the window, scroll or press plus and minus to zoom, use the arrow keys to move it (Shift for bigger steps), Enter to finish, Escape to cancel."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onViewportKey}
        className="relative h-[min(60vh,560px)] min-h-[260px] touch-none cursor-grab select-none overflow-hidden rounded-md border bg-muted/40 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 active:cursor-grabbing"
      >
        <canvas ref={canvasRef} role="img" aria-label={`The photo with the crop window. It shows ${Math.round(crop.width)} by ${Math.round(crop.height)} pixels of ${source.width} by ${source.height}.`} className="absolute inset-0 block h-full w-full" />
        <div
          aria-hidden
          className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
          style={{ left: layout.window.x, top: layout.window.y, width: layout.window.width, height: layout.window.height }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Crop shape">
        <span className="text-sm text-muted-foreground">Shape</span>
        {CROP_ASPECTS.filter((aspect) => aspect.id !== 'free').map((aspect) => (
          <Button key={aspect.id} type="button" variant="outline" size="sm" onClick={() => setDraft((current) => setLayerAspect(current, aspect.id))}>
            {aspect.label}
          </Button>
        ))}
        <Button type="button" variant="ghost" size="sm" onClick={() => setDraft((current) => resetLayerCrop(current))}>
          Reset crop
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
          <Minus className="size-4" aria-hidden />
        </Button>
        <Slider
          aria-label="Zoom"
          className={cn('flex-1')}
          min={MIN_ZOOM_DISPLAY}
          max={Math.max(MIN_ZOOM_DISPLAY + 0.01, maxZoom)}
          step={0.01}
          value={[Math.min(Math.max(MIN_ZOOM_DISPLAY, zoom), Math.max(MIN_ZOOM_DISPLAY + 0.01, maxZoom))]}
          onValueChange={(next) => {
            const first = next[0];
            if (first !== undefined) setDraft((current) => zoomLayerCrop(current, first));
          }}
        />
        <Button type="button" variant="outline" size="icon" className="size-8" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
          <Plus className="size-4" aria-hidden />
        </Button>
        <span className="w-14 text-right text-sm tabular-nums text-muted-foreground">{zoom.toFixed(2)}×</span>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Crop box, in the photo’s own pixels</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <LabeledNumber label="Left" unit="px" value={crop.x} min={0} max={source.width} onChange={(x) => setDraft((current) => setLayerCropRect(current, { x }))} />
          <LabeledNumber label="Top" unit="px" value={crop.y} min={0} max={source.height} onChange={(y) => setDraft((current) => setLayerCropRect(current, { y }))} />
          <LabeledNumber label="Width" unit="px" value={crop.width} min={1} max={source.width} onChange={(width) => setDraft((current) => setLayerCropRect(current, { width }))} />
          <LabeledNumber label="Height" unit="px" value={crop.height} min={1} max={source.height} onChange={(height) => setDraft((current) => setLayerCropRect(current, { height }))} />
        </div>
        <p className="text-xs text-muted-foreground">
          The photo is {source.width} × {source.height} px; this crop is {ratio >= 1 ? `${ratio.toFixed(2)} : 1` : `1 : ${(1 / ratio).toFixed(2)}`}. The crop never leaves the photo, and the photo is never stretched: the frame on the canvas follows the crop.
        </p>
      </fieldset>
    </div>
  );
}
