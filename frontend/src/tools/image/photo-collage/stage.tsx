// Photo Collage: the stage. The preview canvas draws the collage; a layer of plain elements on top shows
// the selection, its handles and the snap guides, and one pointer handler turns drags into edits. Every
// edit is also reachable from the panels without a pointer (D72): the handles are for the mouse and touch.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { normalizeRotation } from '@/lib/editor-maths';
import { cn } from '@/lib/utils';
import { createPainter, type Painter } from './canvas';
import type { Side } from './crop';
import { CHECKER } from './fields';
import { bearing, frameBounds, unionBounds, type Box, type Corner, type Point } from './geometry';
import {
  SNAP_THRESHOLD,
  describeCollage,
  findLayer,
  hitTest,
  marqueeSelect,
  movableIds,
  nudgeLayers,
  previewScale,
  replaceLayer,
  rotateLayer,
  scaleLayerFromCorner,
  snapMove,
  snapScaleLayer,
  snapTrimLayer,
  toggleSelection,
  translateLayers,
  trimExtentAt,
  trimLayer,
  type Doc,
  type PhotoLayer,
  type ResizeSnap,
} from './logic';
import type { PictureStore } from './store';

export type Zoom = 'fit' | 0.5 | 1 | 1.5 | 2;

export interface StageProps {
  doc: Doc;
  selection: string[];
  store: PictureStore;
  zoom: Zoom;
  /** Snap to the canvas and to the other photos while moving or resizing (Alt turns it off for one drag). */
  snap: boolean;
  /** Shown in the middle of the canvas, over it, while there is nothing to see. */
  emptyState?: ReactNode;
  onSelect: (ids: string[]) => void;
  /** Applies a change as one edit; edits with the same key in a row are one undo step. */
  onEdit: (change: (doc: Doc) => Doc, key: string | null) => void;
  onEndRun: () => void;
  onDelete: () => void;
  onOpenCrop: (id: string) => void;
}

type Gesture =
  | { kind: 'move'; pointerId: number; origin: Doc; ids: string[]; origins: { id: string; x: number; y: number }[]; start: Point; moved: boolean; collapseTo: string | null }
  | { kind: 'scale'; pointerId: number; origin: Doc; id: string; corner: Corner }
  | { kind: 'trim'; pointerId: number; origin: Doc; id: string; side: Side }
  | { kind: 'rotate'; pointerId: number; origin: Doc; id: string; offset: number }
  | { kind: 'marquee'; pointerId: number; from: Point; base: string[] };

interface Guides {
  xs: number[];
  ys: number[];
}
const NO_GUIDES: Guides = { xs: [], ys: [] };

/** The guides to draw for a resize: none when no edge sits on a line, which keeps the same object so nothing re-renders for it. */
function guidesOf(resized: ResizeSnap): Guides {
  return resized.guidesX.length > 0 || resized.guidesY.length > 0 ? { xs: resized.guidesX, ys: resized.guidesY } : NO_GUIDES;
}

const NUDGE = 1;
const NUDGE_BIG = 10;
/** A drag shorter than this many screen pixels is a click. */
const DRAG_DEAD_ZONE = 3;
/** Edge handles are left out of frames shorter than this many screen pixels, where they would sit on the corners. */
const MIN_EDGE_HANDLE_FRAME = 56;
const MAX_FIT_SCALE = 2;

const CORNER_HANDLES: { name: Corner; left: string; top: string; cursor: string }[] = [
  { name: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize' },
  { name: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize' },
  { name: 'se', left: '100%', top: '100%', cursor: 'nwse-resize' },
  { name: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize' },
];
const EDGE_HANDLES: { name: 'n' | 'e' | 's' | 'w'; side: Side; left: string; top: string; cursor: string; horizontal: boolean }[] = [
  { name: 'n', side: 'top', left: '50%', top: '0%', cursor: 'ns-resize', horizontal: false },
  { name: 'e', side: 'right', left: '100%', top: '50%', cursor: 'ew-resize', horizontal: true },
  { name: 's', side: 'bottom', left: '50%', top: '100%', cursor: 'ns-resize', horizontal: false },
  { name: 'w', side: 'left', left: '0%', top: '50%', cursor: 'ew-resize', horizontal: true },
];
const EDGE_SIDE: Record<string, Side> = { n: 'top', e: 'right', s: 'bottom', w: 'left' };
const CORNERS = new Set<string>(['nw', 'ne', 'se', 'sw']);

function isCorner(name: string): name is Corner {
  return CORNERS.has(name);
}

/** The photos named by `ids`, in stacking order, that exist in the document. */
function layersOf(doc: Doc, ids: readonly string[]): PhotoLayer[] {
  return doc.layers.filter((layer) => ids.includes(layer.id));
}

function Handle({ name, left, top, cursor }: { name: string; left: string; top: string; cursor: string }) {
  return (
    <span
      data-handle={name}
      aria-hidden
      className="pointer-events-auto absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center [@media(pointer:coarse)]:size-11"
      style={{ left, top, cursor }}
    >
      <span className="block size-2.5 rounded-[2px] border-[1.5px] border-sky-600 bg-white shadow-sm [@media(pointer:coarse)]:size-3.5" />
    </span>
  );
}

export function Stage({ doc, selection, store, zoom, snap, emptyState, onSelect, onEdit, onEndRun, onDelete, onOpenCrop }: StageProps) {
  const { width: W, height: H } = doc.size;
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painterRef = useRef<Painter | null>(null);
  const gestureRef = useRef<Gesture | null>(null);

  // The room the canvas can use: the holder's width, and about three quarters of the window's height.
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const update = () => setAvailable({ width: Math.max(0, node.clientWidth - 24), height: Math.max(240, Math.round(window.innerHeight * 0.72)) });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const fitScale = available.width > 0 ? Math.min(MAX_FIT_SCALE, available.width / W, available.height / H) : 0.4;
  const cssScale = zoom === 'fit' ? fitScale : zoom;
  const displayWidth = Math.max(1, Math.round(W * cssScale));
  const displayHeight = Math.max(1, Math.round(H * cssScale));
  const selectedLayers = layersOf(doc, selection);
  const single = selectedLayers.length === 1 ? (selectedLayers[0] ?? null) : null;
  const handlesFor = single && !single.locked && !single.hidden ? single : null;
  const group = selectedLayers.length > 1 ? unionBounds(selectedLayers.map((layer) => frameBounds(layer))) : null;

  // Draw the preview whenever the collage or its size on screen changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const scale = previewScale(doc.size, cssScale, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(doc.size.width * scale));
    const height = Math.max(1, Math.round(doc.size.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    painterRef.current ??= createPainter();
    painterRef.current.draw(context, doc, store, { scale: width / doc.size.width });
  }, [doc, store, cssScale]);
  useEffect(
    () => () => {
      painterRef.current?.release();
      painterRef.current = null;
    },
    [],
  );

  // --- pointer ---------------------------------------------------------------------------------

  /** A pointer position as a canvas point, measured from the canvas centre (D50). */
  const toPoint = (event: { clientX: number; clientY: number }): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return { x: ((event.clientX - rect.left) / rect.width) * W - W / 2, y: ((event.clientY - rect.top) / rect.height) * H - H / 2 };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gestureRef.current) return;
    const point = toPoint(event);
    const pointerId = event.pointerId;
    const handle = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-handle]')?.dataset.handle : undefined;
    let gesture: Gesture | null = null;

    if (handle && handlesFor) {
      if (handle === 'rotate') gesture = { kind: 'rotate', pointerId, origin: doc, id: handlesFor.id, offset: handlesFor.rotation - bearing({ x: handlesFor.x, y: handlesFor.y }, point) };
      else if (isCorner(handle)) gesture = { kind: 'scale', pointerId, origin: doc, id: handlesFor.id, corner: handle };
      else if (EDGE_SIDE[handle]) gesture = { kind: 'trim', pointerId, origin: doc, id: handlesFor.id, side: EDGE_SIDE[handle] ?? 'right' };
    } else {
      const hit = hitTest(doc, point);
      if (hit) {
        if (event.shiftKey || event.ctrlKey || event.metaKey) {
          onSelect(toggleSelection(selection, hit));
          return;
        }
        const inSelection = selection.includes(hit);
        const ids = inSelection ? selection : [hit];
        if (!inSelection) onSelect([hit]);
        const movable = layersOf(doc, movableIds(doc, ids));
        gesture = {
          kind: 'move',
          pointerId,
          origin: doc,
          ids: movable.map((layer) => layer.id),
          origins: movable.map((layer) => ({ id: layer.id, x: layer.x, y: layer.y })),
          start: point,
          moved: false,
          collapseTo: inSelection && selection.length > 1 ? hit : null,
        };
      } else {
        const additive = event.shiftKey || event.ctrlKey || event.metaKey;
        if (!additive) onSelect([]);
        gesture = { kind: 'marquee', pointerId, from: point, base: additive ? selection : [] };
      }
    }
    if (!gesture) return;
    gestureRef.current = gesture;
    event.currentTarget.focus({ preventScroll: true });
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      // The pointer is already gone (a very short touch): the gesture ends on its own.
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture) {
      // Show what a press would do, without re-rendering.
      const target = event.target instanceof Element && event.target.closest('[data-handle]');
      if (!target) event.currentTarget.style.cursor = hitTest(doc, toPoint(event)) ? 'move' : 'default';
      return;
    }
    if (gesture.pointerId !== event.pointerId) return;
    const point = toPoint(event);
    switch (gesture.kind) {
      case 'move': {
        let dx = point.x - gesture.start.x;
        let dy = point.y - gesture.start.y;
        if (!gesture.moved && Math.hypot(dx, dy) * cssScale < DRAG_DEAD_ZONE) return;
        gesture.moved = true;
        if (gesture.ids.length === 0) return;
        if (snap && !event.altKey) {
          const snapped = snapMove(gesture.origin, gesture.ids, dx, dy, SNAP_THRESHOLD / cssScale);
          dx = snapped.dx;
          dy = snapped.dy;
          setGuides({ xs: snapped.guidesX, ys: snapped.guidesY });
        } else {
          setGuides(NO_GUIDES);
        }
        const { origin, origins } = gesture;
        onEdit(() => translateLayers(origin, origins, dx, dy), `move:${gesture.ids.join(',')}`);
        break;
      }
      case 'scale': {
        const layer = findLayer(gesture.origin, gesture.id);
        if (!layer) return;
        // Resizing snaps like moving does (D74). Alt skips it for the drag, and a corner then scales from the centre.
        const resized: ResizeSnap =
          snap && !event.altKey
            ? snapScaleLayer(gesture.origin, layer, gesture.corner, point, SNAP_THRESHOLD / cssScale)
            : { layer: scaleLayerFromCorner(layer, gesture.corner, point, event.altKey), guidesX: [], guidesY: [] };
        setGuides(guidesOf(resized));
        const { origin } = gesture;
        onEdit(() => replaceLayer(origin, resized.layer), `scale:${gesture.id}`);
        break;
      }
      case 'trim': {
        const layer = findLayer(gesture.origin, gesture.id);
        if (!layer) return;
        const resized: ResizeSnap =
          snap && !event.altKey
            ? snapTrimLayer(gesture.origin, layer, gesture.side, point, SNAP_THRESHOLD / cssScale)
            : { layer: trimLayer(layer, gesture.side, trimExtentAt(layer, gesture.side, point)), guidesX: [], guidesY: [] };
        setGuides(guidesOf(resized));
        const { origin } = gesture;
        onEdit(() => replaceLayer(origin, resized.layer), `trim:${gesture.id}`);
        break;
      }
      case 'rotate': {
        const layer = findLayer(gesture.origin, gesture.id);
        if (!layer) return;
        const next = rotateLayer(layer, normalizeRotation(bearing({ x: layer.x, y: layer.y }, point) + gesture.offset), event.shiftKey);
        const { origin } = gesture;
        onEdit(() => replaceLayer(origin, next), `rotate:${gesture.id}`);
        break;
      }
      case 'marquee': {
        setMarquee({ minX: Math.min(gesture.from.x, point.x), minY: Math.min(gesture.from.y, point.y), maxX: Math.max(gesture.from.x, point.x), maxY: Math.max(gesture.from.y, point.y) });
        const picked = marqueeSelect(doc, gesture.from, point);
        onSelect([...new Set([...gesture.base, ...picked])]);
        break;
      }
    }
  };

  const endGesture = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    if (gesture.kind === 'move' && !gesture.moved && gesture.collapseTo) onSelect([gesture.collapseTo]);
    setGuides(NO_GUIDES);
    setMarquee(null);
    onEndRun();
  };

  const onDoubleClick = (event: { clientX: number; clientY: number }) => {
    const hit = hitTest(doc, toPoint(event));
    if (hit) onOpenCrop(hit);
  };

  // --- keyboard (when the stage has focus) -----------------------------------------------------

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? NUDGE_BIG : NUDGE;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) {
      if (selection.length === 0) return;
      event.preventDefault();
      onEdit((current) => nudgeLayers(current, selection, move[0], move[1]), 'nudge');
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onDelete();
    } else if (event.key === 'Enter' && single) {
      event.preventDefault();
      onOpenCrop(single.id);
    } else if (event.key === 'Escape') {
      onSelect([]);
    }
  };
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key.startsWith('Arrow')) onEndRun();
  };

  // --- overlay ---------------------------------------------------------------------------------

  const px = (value: number) => value * cssScale;
  const frameStyle = (layer: PhotoLayer) => ({
    left: px(W / 2 + layer.x),
    top: px(H / 2 + layer.y),
    width: px(layer.width),
    height: px(layer.height),
    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg)`,
  });
  const boxStyle = (box: Box) => ({ left: px(W / 2 + box.minX), top: px(H / 2 + box.minY), width: px(box.maxX - box.minX), height: px(box.maxY - box.minY) });
  const label = `${describeCollage(doc)} ${selection.length === 0 ? 'Nothing is selected.' : `${selection.length} selected.`}`;

  return (
    <div ref={measure} className="relative overflow-auto rounded-lg border bg-muted/40 p-3">
      <div
        ref={stageRef}
        role="group"
        tabIndex={0}
        aria-label={`${label} Click a photo to select it, drag to move it, use the arrow keys to nudge it (Shift for 10 pixels), Enter to crop, Delete to remove. The panels have every setting as a number.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        className="relative mx-auto touch-none select-none rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
        style={{ width: displayWidth, height: displayHeight }}
      >
        <div aria-hidden className={cn('absolute inset-0', doc.background.kind === 'transparent' && CHECKER)} />
        <canvas ref={canvasRef} role="img" aria-label={describeCollage(doc)} className="absolute inset-0 block h-full w-full" />

        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-visible">
          {selectedLayers.map((layer) => (
            <div
              key={layer.id}
              className={cn('absolute border', layer.id === handlesFor?.id ? 'border-sky-500' : 'border-dashed border-sky-400', layer.hidden && 'opacity-50')}
              style={frameStyle(layer)}
            >
              {layer.id === handlesFor?.id && (
                <>
                  {CORNER_HANDLES.map((handle) => (
                    <Handle key={handle.name} {...handle} />
                  ))}
                  {EDGE_HANDLES.filter((handle) => px(handle.horizontal ? layer.height : layer.width) >= MIN_EDGE_HANDLE_FRAME).map((handle) => (
                    <Handle key={handle.name} name={handle.name} left={handle.left} top={handle.top} cursor={handle.cursor} />
                  ))}
                  <span className="absolute left-1/2 -top-7 h-7 w-px -translate-x-1/2 bg-sky-500" />
                  <span
                    data-handle="rotate"
                    className="pointer-events-auto absolute left-1/2 -top-7 z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center [@media(pointer:coarse)]:size-11"
                  >
                    <span className="block size-3 rounded-full border-[1.5px] border-sky-600 bg-white shadow-sm [@media(pointer:coarse)]:size-4" />
                  </span>
                </>
              )}
            </div>
          ))}
          {group && <div className="absolute border border-dashed border-sky-600" style={boxStyle(group)} />}
          {guides.xs.map((x) => (
            <div key={`x${x}`} className="absolute inset-y-0 w-px bg-fuchsia-500" style={{ left: px(W / 2 + x) }} />
          ))}
          {guides.ys.map((y) => (
            <div key={`y${y}`} className="absolute inset-x-0 h-px bg-fuchsia-500" style={{ top: px(H / 2 + y) }} />
          ))}
          {marquee && <div className="absolute border border-sky-500 bg-sky-500/10" style={boxStyle(marquee)} />}
        </div>
      </div>
      {emptyState && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">{emptyState}</div>}
    </div>
  );
}
