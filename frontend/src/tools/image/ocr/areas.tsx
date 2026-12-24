// OCR: the picture with its areas (D76). The user draws boxes on the preview and only those are read; the
// image itself is never cut. A box is a rectangle in the picture's own pixels, so resizing the window or the
// preview never moves it. Every edit has a pointer way (mouse and touch: draw on the picture, drag a box,
// drag a handle) and a keyboard way (Add area, arrow keys, Shift and the arrow keys, Delete). The numbers are
// the boxes' places in the list, so deleting one renumbers the rest.
import { AlertCircle, Eraser, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  MAX_AREAS,
  addArea,
  areaFromCorners,
  areaProblemMessage,
  canHoldAreas,
  defaultArea,
  describeArea,
  grabOffset,
  handleHitCap,
  keyboardStep,
  moveArea,
  previewToImagePoint,
  removeArea,
  resizeAreaBy,
  resizeAreaTo,
  type AreaAdded,
  type AreaHandle,
  type AreaRect,
  type OcrArea,
  type Point,
  type Size,
} from './logic';

/** A press that moves less than this many screen pixels is a click, not a drag. */
const DRAG_DEAD_ZONE = 3;
/** Handles on the middle of a side are left off a box shorter or narrower than this many screen pixels, where they would sit on the corners. */
const MIN_SIDE_HANDLE_BOX = 56;
/** A box's number sits just above it (or just below, near the top of the picture), so it never covers the text inside; it needs this many screen pixels of room. */
const BADGE_ROOM = 24;
const BADGE_CLASSES = {
  above: '-left-0.5 -top-5.5 rounded-t-sm',
  below: '-bottom-5.5 -left-0.5 rounded-b-sm',
  inside: 'left-0 top-0 rounded-br-sm',
} as const;

const HANDLES: readonly { name: AreaHandle; left: string; top: string; cursor: string }[] = [
  { name: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize' },
  { name: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize' },
  { name: 'se', left: '100%', top: '100%', cursor: 'nwse-resize' },
  { name: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize' },
  { name: 'n', left: '50%', top: '0%', cursor: 'ns-resize' },
  { name: 'e', left: '100%', top: '50%', cursor: 'ew-resize' },
  { name: 's', left: '50%', top: '100%', cursor: 'ns-resize' },
  { name: 'w', left: '0%', top: '50%', cursor: 'ew-resize' },
];
const HANDLE_NAMES = new Set<string>(HANDLES.map((handle) => handle.name));
const isHandle = (value: string | undefined): value is AreaHandle => value !== undefined && HANDLE_NAMES.has(value);

const ARROWS: Record<string, readonly [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

type Gesture = { pointerId: number; startX: number; startY: number; engaged: boolean } & (
  | { kind: 'draw'; from: Point; latest: Point }
  | { kind: 'move'; origin: OcrArea; from: Point; latest: OcrArea }
  /** `grab` is how far from the edge the handle was pressed, so the edge follows the pointer's movement instead of jumping to it. */
  | { kind: 'resize'; origin: OcrArea; handle: AreaHandle; grab: Point; latest: OcrArea }
);

/** A box as a share of the picture, so it stays on the same pixels at any size of the preview. */
function boxStyle(rect: AreaRect, picture: Size) {
  return {
    left: `${(rect.x / picture.width) * 100}%`,
    top: `${(rect.y / picture.height) * 100}%`,
    width: `${(rect.width / picture.width) * 100}%`,
    height: `${(rect.height / picture.height) * 100}%`,
  };
}

/**
 * One drag handle. `cap` holds its pressable square to a share of a small box (`handleHitCap`), so the middle of the box stays free to
 * move it. On a touch screen the handles are big (44 px) and only the corners are kept: they resize both sides, and the ones in the
 * middle of a side would sit on the body of any box a finger can draw on a phone.
 */
function Handle({ name, left, top, cursor, cap }: { name: AreaHandle; left: string; top: string; cursor: string; cap: number }) {
  return (
    <span
      data-handle={name}
      aria-hidden
      className={cn(
        'pointer-events-auto absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center pointer-coarse:size-11',
        name.length === 1 && 'pointer-coarse:hidden',
      )}
      style={{ left, top, cursor, maxWidth: cap, maxHeight: cap }}
    >
      <span className="block size-2.5 rounded-[2px] border-[1.5px] border-sky-600 bg-white shadow-sm pointer-coarse:size-3.5" />
    </span>
  );
}

export interface AreaEditorProps {
  /** The picture to show: an object URL of the file. */
  src: string;
  /** The picture's upright size in pixels, known once it has loaded. Until then nothing can be drawn. */
  imageSize: Size | null;
  areas: readonly OcrArea[];
  /** True while a read is running: the areas are locked. */
  disabled: boolean;
  onAreasChange: (areas: OcrArea[]) => void;
  onImageLoad: (size: Size) => void;
  onImageError: () => void;
}

export function AreaEditor({ src, imageSize, areas, disabled, onAreasChange, onImageLoad, onImageError }: AreaEditorProps) {
  const baseId = useId();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [note, setNote] = useState<{ text: string; problem: boolean } | null>(null);
  /** The box being drawn, until the pointer is released. */
  const [draft, setDraft] = useState<AreaRect | null>(null);
  /** The area being moved or resized, until the pointer is released: the list changes once, at the end. */
  const [live, setLive] = useState<OcrArea | null>(null);
  /** The picture's size on screen, for leaving off handles that would crowd a small box. */
  const [frame, setFrame] = useState<Size>({ width: 0, height: 0 });

  const overlayRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const boxRefs = useRef(new Map<number, HTMLDivElement>());
  const gestureRef = useRef<Gesture | null>(null);
  /** An area to focus once it is on the page (a new one). */
  const focusRef = useRef<number | null>(null);

  const loaded = imageSize !== null;
  const canDraw = canHoldAreas(imageSize);
  const atLimit = areas.length >= MAX_AREAS;
  const shown = areas.map((area) => (live && live.id === area.id ? live : area));

  useEffect(() => {
    const node = overlayRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setFrame({ width: node.clientWidth, height: node.clientHeight }));
    observer.observe(node);
    return () => observer.disconnect();
  }, [loaded]);

  // A new area is focused as soon as it is on the page, so the keys work on it at once.
  useEffect(() => {
    const id = focusRef.current;
    if (id === null) return;
    focusRef.current = null;
    boxRefs.current.get(id)?.focus();
  });

  const say = (text: string, problem = false) => setNote({ text, problem });

  /** A pointer position as a point on the picture, in image pixels. */
  const toImage = (event: { clientX: number; clientY: number }): Point | null => {
    const node = overlayRef.current;
    if (!node || !imageSize) return null;
    const rect = node.getBoundingClientRect();
    return previewToImagePoint({ x: event.clientX - rect.left, y: event.clientY - rect.top }, { width: rect.width, height: rect.height }, imageSize);
  };

  const replace = (next: OcrArea) => onAreasChange(areas.map((area) => (area.id === next.id ? next : area)));

  const finishAdd = (result: AreaAdded) => {
    if (result.problem || !result.added) {
      say(areaProblemMessage(result.problem ?? 'too-small'), true);
      return;
    }
    onAreasChange(result.areas);
    setSelectedId(result.added.id);
    focusRef.current = result.added.id;
    say(`Area ${result.areas.length} added.`);
  };

  const remove = (id: number) => {
    const index = areas.findIndex((area) => area.id === id);
    if (disabled || index === -1) return;
    const next = removeArea(areas, id);
    const neighbour = next[index] ?? next[index - 1];
    setSelectedId(neighbour?.id ?? null);
    // The area that takes its place (or the one before it) keeps the focus; with none left, the Add area button does.
    if (neighbour) boxRefs.current.get(neighbour.id)?.focus();
    else addButtonRef.current?.focus();
    onAreasChange(next);
    say(`Area ${index + 1} removed.${index < next.length ? ' The areas after it were renumbered.' : ''}`);
  };

  const clear = () => {
    if (disabled || areas.length === 0) return;
    onAreasChange([]);
    setSelectedId(null);
    addButtonRef.current?.focus();
    say('All areas removed. The whole image will be read.');
  };

  const addByButton = () => {
    if (!imageSize || disabled) return;
    finishAdd(addArea(areas, defaultArea(areas.length, imageSize), imageSize));
  };

  // --- pointer: mouse and touch -------------------------------------------------------------------

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || !canDraw || !imageSize || event.button !== 0 || gestureRef.current) return;
    const point = toImage(event);
    if (!point) return;
    const target = event.target instanceof Element ? event.target : null;
    const handle = target?.closest<HTMLElement>('[data-handle]')?.dataset.handle;
    const boxNode = target?.closest<HTMLElement>('[data-area]');
    const area = shown.find((candidate) => String(candidate.id) === boxNode?.dataset.area);
    const base = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, engaged: false };

    if (area && isHandle(handle)) {
      gestureRef.current = { ...base, kind: 'resize', origin: area, handle, grab: grabOffset(area, handle, point), latest: area };
    } else if (area) {
      gestureRef.current = { ...base, kind: 'move', origin: area, from: point, latest: area };
    } else {
      setSelectedId(null);
      if (atLimit) {
        say(areaProblemMessage('limit'), true);
        return;
      }
      gestureRef.current = { ...base, kind: 'draw', from: point, latest: point };
    }
    if (area) {
      setSelectedId(area.id);
      boxRefs.current.get(area.id)?.focus({ preventScroll: true });
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone (a very short touch): the gesture ends on its own.
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId || !imageSize) return;
    if (!gesture.engaged) {
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < DRAG_DEAD_ZONE) return;
      gesture.engaged = true;
    }
    const point = toImage(event);
    if (!point) return;
    if (gesture.kind === 'draw') {
      gesture.latest = point;
      setDraft({ x: Math.min(gesture.from.x, point.x), y: Math.min(gesture.from.y, point.y), width: Math.abs(point.x - gesture.from.x), height: Math.abs(point.y - gesture.from.y) });
    } else {
      gesture.latest =
        gesture.kind === 'move'
          ? moveArea(gesture.origin, point.x - gesture.from.x, point.y - gesture.from.y, imageSize)
          : resizeAreaTo(gesture.origin, gesture.handle, { x: point.x - gesture.grab.x, y: point.y - gesture.grab.y }, imageSize);
      setLive(gesture.latest);
    }
  };

  const finish = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    setDraft(null);
    setLive(null);
    // A press that never became a drag changes nothing; a cancelled drag (the browser took the touch) is dropped.
    if (cancelled || !gesture.engaged || !imageSize) return;
    if (gesture.kind === 'draw') {
      finishAdd(addArea(areas, areaFromCorners(gesture.from, toImage(event) ?? gesture.latest, imageSize), imageSize));
    } else {
      replace(gesture.latest);
      // The same words as the keys give, so the status line never keeps saying "Area 1 added." about a box that has since moved.
      say(describeArea(gesture.latest, areas.findIndex((candidate) => candidate.id === gesture.latest.id) + 1));
    }
  };

  // --- keyboard: on one box -----------------------------------------------------------------------

  const onBoxKeyDown = (event: KeyboardEvent<HTMLDivElement>, area: OcrArea, number: number) => {
    if (disabled || !imageSize || event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS[event.key];
    if (arrow) {
      event.preventDefault();
      const step = keyboardStep(imageSize);
      const next = event.shiftKey ? resizeAreaBy(area, arrow[0] * step, arrow[1] * step, imageSize) : moveArea(area, arrow[0] * step, arrow[1] * step, imageSize);
      replace(next);
      say(describeArea(next, number));
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(area.id);
    }
  };

  const selectFromList = (id: number) => {
    setSelectedId(id);
    boxRefs.current.get(id)?.focus();
  };

  const roomAbove = (area: AreaRect) => (imageSize ? (area.y / imageSize.height) * frame.height : 0);
  const screenWidth = (area: AreaRect) => (imageSize ? (area.width / imageSize.width) * frame.width : 0);
  const screenHeight = (area: AreaRect) => (imageSize ? (area.height / imageSize.height) * frame.height : 0);
  const roomBelow = (area: AreaRect) => (imageSize ? ((imageSize.height - area.y - area.height) / imageSize.height) * frame.height : 0);
  /** Where a box's number goes: above the box, else below it, and only in its corner when there is no room either way. */
  const badgePlace = (area: AreaRect): keyof typeof BADGE_CLASSES => (roomAbove(area) >= BADGE_ROOM ? 'above' : roomBelow(area) >= BADGE_ROOM ? 'below' : 'inside');

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative w-fit max-w-full select-none self-start">
        <img
          src={src}
          alt="Preview of the selected image"
          draggable={false}
          className="block h-auto max-h-80 w-auto max-w-full rounded-md bg-muted/30 ring-1 ring-border"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) onImageLoad({ width: naturalWidth, height: naturalHeight });
          }}
          onError={onImageError}
        />
        {imageSize && (
          <div
            ref={overlayRef}
            role="group"
            aria-label="Areas on the image"
            className={cn('absolute inset-0', canDraw && !disabled && 'cursor-crosshair touch-none')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => finish(event, false)}
            onPointerCancel={(event) => finish(event, true)}
          >
            {shown.map((area, index) => {
              const number = index + 1;
              const selected = area.id === selectedId;
              const descriptionId = `${baseId}-area-${area.id}`;
              return (
                <div
                  key={area.id}
                  ref={(node) => {
                    if (node) boxRefs.current.set(area.id, node);
                    else boxRefs.current.delete(area.id);
                  }}
                  data-area={area.id}
                  role="group"
                  tabIndex={disabled ? -1 : 0}
                  aria-label={`Area ${number}`}
                  aria-describedby={descriptionId}
                  onFocus={() => setSelectedId(area.id)}
                  onKeyDown={(event) => onBoxKeyDown(event, area, number)}
                  className={cn(
                    'absolute box-border rounded-[2px] border-2 border-sky-500 bg-sky-500/10 shadow-[0_0_0_1px_rgba(255,255,255,0.7)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60',
                    !disabled && 'cursor-move',
                    selected && 'z-10 border-sky-600 bg-sky-500/20',
                  )}
                  style={boxStyle(area, imageSize)}
                >
                  <span id={descriptionId} className="sr-only">
                    {describeArea(area, number)} The arrow keys move it, Shift with the arrow keys resizes it, and Delete removes it.
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute flex h-5 min-w-5 items-center justify-center bg-sky-700 px-1 text-xs font-semibold leading-none tabular-nums text-white',
                      BADGE_CLASSES[badgePlace(area)],
                    )}
                  >
                    {number}
                  </span>
                  {selected &&
                    !disabled &&
                    HANDLES.filter((handle) => {
                      if (handle.name === 'n' || handle.name === 's') return screenWidth(area) >= MIN_SIDE_HANDLE_BOX;
                      if (handle.name === 'e' || handle.name === 'w') return screenHeight(area) >= MIN_SIDE_HANDLE_BOX;
                      return true;
                    }).map((handle) => <Handle key={handle.name} {...handle} cap={handleHitCap({ width: screenWidth(area), height: screenHeight(area) })} />)}
                </div>
              );
            })}
            {draft && <div aria-hidden className="pointer-events-none absolute box-border border-2 border-dashed border-sky-500 bg-sky-500/10" style={boxStyle(draft, imageSize)} />}
          </div>
        )}
      </div>

      {loaded && !canDraw ? (
        <p className="text-xs text-muted-foreground">This image is too small to draw areas on, so the whole image is read.</p>
      ) : (
        loaded && (
          <>
            <p className="text-xs text-muted-foreground">
              Optional: drag on the image to draw an area, and only the areas are read, in order. The image itself is never changed. Select an area to move it with the arrow keys, resize it with
              Shift and the arrow keys, or remove it with Delete.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <Button ref={addButtonRef} type="button" variant="outline" size="sm" onClick={addByButton} disabled={disabled || atLimit}>
                <Plus aria-hidden />
                Add area
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={clear} disabled={disabled || areas.length === 0}>
                <Eraser aria-hidden />
                Clear areas
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                {areas.length} of {MAX_AREAS} areas
                {atLimit ? ': delete one to add another' : ''}
              </span>
            </div>

            <p role="status" aria-live="polite" className="flex min-h-4 items-start gap-1.5 text-xs">
              {note?.problem && <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />}
              <span className={note?.problem ? 'text-foreground' : 'text-muted-foreground'}>{note?.text ?? ''}</span>
            </p>

            {areas.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground">Only these areas are read, in the order of their numbers. Clear areas to read the whole image.</p>
                <ol aria-label="Areas to read" className="flex flex-col gap-1">
                  {areas.map((area, index) => (
                    <li key={area.id} className={cn('flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-sm', area.id === selectedId && 'border-ring')}>
                      <button
                        type="button"
                        onClick={() => selectFromList(area.id)}
                        className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 rounded-sm text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      >
                        <span className="font-medium">Area {index + 1}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {formatNumber(area.width)} × {formatNumber(area.height)} px
                        </span>
                      </button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove area ${index + 1}`} title={`Remove area ${index + 1}`} onClick={() => remove(area.id)} disabled={disabled}>
                        <X aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">No areas yet: the whole image is read.</p>
            )}
          </>
        )
      )}
    </div>
  );
}
