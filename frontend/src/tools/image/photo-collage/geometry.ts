// Photo Collage: the maths of rotated rectangles (corners, bounds, hit tests, corner scaling, rotation
// handle angles, snapping, align and distribute). Pure: no DOM, and nothing here knows what a photo is,
// so logic.ts wraps these for layers (D72, D73).
//
// Coordinates are centre-relative canvas units (D50): (0, 0) is the canvas centre and y grows downward.
// Angles are degrees, clockwise on screen, as `ctx.rotate` draws them.

export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned box. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A rotated rectangle: its centre, its size and its rotation. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export type FrameShape = 'rectangle' | 'rounded' | 'ellipse';
export type Corner = 'nw' | 'ne' | 'se' | 'sw';

const RAD = Math.PI / 180;

function finitePoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

// ---------------------------------------------------------------------------------------------
// Points, corners and bounds
// ---------------------------------------------------------------------------------------------

/** Rotates a point about the origin, clockwise on screen. */
export function rotatePoint(point: Point, degrees: number): Point {
  const sin = Math.sin(degrees * RAD);
  const cos = Math.cos(degrees * RAD);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

/** A point in the frame's own axes (origin at its centre, not rotated) to canvas coordinates. */
export function toCanvas(frame: Frame, local: Point): Point {
  const rotated = rotatePoint(local, frame.rotation);
  return { x: frame.x + rotated.x, y: frame.y + rotated.y };
}

/** A canvas point to the frame's own axes. */
export function toLocal(frame: Frame, point: Point): Point {
  return rotatePoint({ x: point.x - frame.x, y: point.y - frame.y }, -frame.rotation);
}

/** The four corners in canvas coordinates: top-left, top-right, bottom-right, bottom-left (before rotation). */
export function frameCorners(frame: Frame): [Point, Point, Point, Point] {
  const hw = frame.width / 2;
  const hh = frame.height / 2;
  return [toCanvas(frame, { x: -hw, y: -hh }), toCanvas(frame, { x: hw, y: -hh }), toCanvas(frame, { x: hw, y: hh }), toCanvas(frame, { x: -hw, y: hh })];
}

/** The smallest axis-aligned box that holds the rotated frame. */
export function frameBounds(frame: Frame): Box {
  const rad = frame.rotation * RAD;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const hx = (frame.width * cos + frame.height * sin) / 2;
  const hy = (frame.width * sin + frame.height * cos) / 2;
  return { minX: frame.x - hx, minY: frame.y - hy, maxX: frame.x + hx, maxY: frame.y + hy };
}

export function unionBounds(boxes: readonly Box[]): Box | null {
  const first = boxes[0];
  if (!first) return null;
  let { minX, minY, maxX, maxY } = first;
  for (const box of boxes) {
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }
  return { minX, minY, maxX, maxY };
}

export function boxCentre(box: Box): Point {
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

/** Two boxes overlap (touching edges do not count). */
export function boxesIntersect(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

/** Makes a box from two opposite corners, in either order (a selection box dragged in any direction). */
export function boxFromPoints(a: Point, b: Point): Box {
  return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
}

// ---------------------------------------------------------------------------------------------
// Hit testing
// ---------------------------------------------------------------------------------------------

/** Is a canvas point inside the frame, respecting its rotation and its shape? `radius` is the rounded-corner radius. */
export function pointInFrame(frame: Frame, point: Point, shape: FrameShape = 'rectangle', radius = 0): boolean {
  if (!finitePoint(point) || !(frame.width > 0) || !(frame.height > 0)) return false;
  const local = toLocal(frame, point);
  const hw = frame.width / 2;
  const hh = frame.height / 2;
  const ax = Math.abs(local.x);
  const ay = Math.abs(local.y);
  if (ax > hw || ay > hh) return false;
  if (shape === 'ellipse') return (local.x / hw) ** 2 + (local.y / hh) ** 2 <= 1;
  if (shape === 'rounded') {
    const r = Math.min(Math.max(radius, 0), hw, hh);
    if (r <= 0 || ax <= hw - r || ay <= hh - r) return true;
    return (ax - (hw - r)) ** 2 + (ay - (hh - r)) ** 2 <= r * r;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Scaling from a corner
// ---------------------------------------------------------------------------------------------

export interface ScaleLimits {
  minWidth: number;
  maxWidth: number;
  /** Scale about the centre (Alt) instead of the opposite corner. */
  fromCentre?: boolean;
}

/** Which way a corner lies from the centre, in the frame's own axes: +1 for the right and bottom, -1 for the left and top. */
function cornerSigns(corner: Corner): { sx: 1 | -1; sy: 1 | -1 } {
  return { sx: corner === 'ne' || corner === 'se' ? 1 : -1, sy: corner === 'sw' || corner === 'se' ? 1 : -1 };
}

/** The width a pointer asks for when it drags a corner: where it sits along the diagonal, before any limit. */
function requestedWidth(frame: Frame, corner: Corner, pointer: Point, fromCentre: boolean): number {
  const { sx, sy } = cornerSigns(corner);
  const local = toLocal(frame, pointer);
  // The anchor is the opposite corner (or the centre); `diagonal` runs from the anchor to the dragged corner.
  const anchor: Point = fromCentre ? { x: 0, y: 0 } : { x: (-sx * frame.width) / 2, y: (-sy * frame.height) / 2 };
  const diagonal: Point = fromCentre ? { x: (sx * frame.width) / 2, y: (sy * frame.height) / 2 } : { x: sx * frame.width, y: sy * frame.height };
  const factor = ((local.x - anchor.x) * diagonal.x + (local.y - anchor.y) * diagonal.y) / (diagonal.x * diagonal.x + diagonal.y * diagonal.y);
  return factor * frame.width;
}

/** The frame at `width`, in proportion, with the corner opposite `corner` held where it is. */
function anchoredFrame(frame: Frame, corner: Corner, width: number): Frame {
  const { sx, sy } = cornerSigns(corner);
  const height = (width * frame.height) / frame.width;
  const placed = toCanvas(frame, { x: (-sx * frame.width) / 2 + (sx * width) / 2, y: (-sy * frame.height) / 2 + (sy * height) / 2 });
  return { x: placed.x, y: placed.y, width, height, rotation: frame.rotation };
}

/**
 * Scales a frame so the dragged corner follows the pointer along the frame's own diagonal: the aspect
 * ratio never changes. The opposite corner stays put (or the centre does, with `fromCentre`). The
 * result is clamped to the width limits; a pointer dragged past the anchor gives the smallest size.
 */
export function scaleFromCorner(frame: Frame, corner: Corner, pointer: Point, limits: ScaleLimits): Frame {
  if (!(frame.width > 0) || !(frame.height > 0) || !finitePoint(pointer)) return frame;
  const fromCentre = limits.fromCentre === true;
  const minWidth = Math.min(limits.minWidth, limits.maxWidth);
  const width = Math.min(limits.maxWidth, Math.max(minWidth, requestedWidth(frame, corner, pointer, fromCentre)));
  if (!fromCentre) return anchoredFrame(frame, corner, width);
  const placed = toCanvas(frame, { x: 0, y: 0 });
  return { x: placed.x, y: placed.y, width, height: (width * frame.height) / frame.width, rotation: frame.rotation };
}

// ---------------------------------------------------------------------------------------------
// Rotation
// ---------------------------------------------------------------------------------------------

/** The direction of `to` as seen from `from`, in degrees: 0 is straight up, positive is clockwise. */
export function bearing(from: Point, to: Point): number {
  if (!finitePoint(from) || !finitePoint(to)) return 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return 0;
  return Math.atan2(dx, -dy) / RAD;
}

/** Rounds an angle to the nearest multiple of `step` degrees. */
export function snapAngle(degrees: number, step = 15): number {
  if (!Number.isFinite(degrees) || !(step > 0)) return 0;
  const snapped = Math.round(degrees / step) * step;
  return Object.is(snapped, -0) ? 0 : snapped;
}

// ---------------------------------------------------------------------------------------------
// Snapping
// ---------------------------------------------------------------------------------------------

/** Lines a moving box can snap to: x for vertical lines, y for horizontal ones. */
export interface SnapTargets {
  xs: number[];
  ys: number[];
}

export interface SnapResult {
  dx: number;
  dy: number;
  /** The vertical and horizontal lines the box now sits on, for drawing guides. */
  guidesX: number[];
  guidesY: number[];
}

/** The canvas edges and centre lines, and the edges and centres of every other box. */
export function snapTargets(others: readonly Box[], canvasWidth: number, canvasHeight: number): SnapTargets {
  const xs = [-canvasWidth / 2, 0, canvasWidth / 2];
  const ys = [-canvasHeight / 2, 0, canvasHeight / 2];
  for (const box of others) {
    xs.push(box.minX, (box.minX + box.maxX) / 2, box.maxX);
    ys.push(box.minY, (box.minY + box.maxY) / 2, box.maxY);
  }
  return { xs, ys };
}

const GUIDE_TOLERANCE = 0.01;

/** The smallest shift (within `threshold`) that puts one of `lines` on one of `targets`, and the target lines it then sits on. */
function snapAxis(lines: readonly number[], targets: readonly number[], threshold: number): { delta: number; guides: number[] } {
  let best: number | null = null;
  for (const line of lines) {
    for (const target of targets) {
      const gap = target - line;
      if (Math.abs(gap) <= threshold && (best === null || Math.abs(gap) < Math.abs(best))) best = gap;
    }
  }
  if (best === null) return { delta: 0, guides: [] };
  const delta = best;
  const guides = new Set<number>();
  for (const line of lines) {
    for (const target of targets) {
      if (Math.abs(line + delta - target) <= GUIDE_TOLERANCE) guides.add(Math.round(target * 100) / 100);
    }
  }
  return { delta, guides: [...guides] };
}

/** How far to shift `box` so its edges or centre lines meet a target within `threshold` (canvas units). */
export function snapBox(box: Box, targets: SnapTargets, threshold: number): SnapResult {
  const limit = Number.isFinite(threshold) ? Math.max(0, threshold) : 0;
  const x = snapAxis([box.minX, (box.minX + box.maxX) / 2, box.maxX], targets.xs, limit);
  const y = snapAxis([box.minY, (box.minY + box.maxY) / 2, box.maxY], targets.ys, limit);
  return { dx: x.delta, dy: y.delta, guidesX: x.guides, guidesY: y.guides };
}

// ---------------------------------------------------------------------------------------------
// Snapping while resizing (D74)
// ---------------------------------------------------------------------------------------------
//
// A resize snaps the edges that move and only those: a corner drag moves the two edges that meet at the
// dragged corner, a side drag moves one. The edges opposite stay where they are, and the frame's own centre
// is never a line to snap to. All of it assumes edges that are vertical and horizontal on the canvas, which
// is so at a rotation of 0°, 90°, 180° or 270°. At any other angle nothing snaps and no guide shows.

export type EdgeSide = 'left' | 'right' | 'top' | 'bottom';

/** The vertical and horizontal lines some edges sit on, for drawing guides. */
export interface GuideLines {
  guidesX: number[];
  guidesY: number[];
}

/** How far from a multiple of 90° a rotation may be and still count as square, in degrees. */
const AXIS_TOLERANCE = 0.01;
/** How far past a limit a line may lie and still be reached: the frame stops at the limit, a hair from the line. */
const REACH_TOLERANCE = 1e-6;
/** A corner or side that moves less than this per unit of width has no width that puts it on a line. */
const MIN_RATE = 1e-9;

/** The direction a side faces, in the frame's own axes. */
const SIDE_NORMALS: Record<EdgeSide, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };

/** Are a frame's edges vertical and horizontal on the canvas? True for a multiple of 90° give or take a hundredth of a degree. */
export function isAxisAligned(rotation: number): boolean {
  if (!Number.isFinite(rotation)) return false;
  const turn = ((rotation % 90) + 90) % 90;
  return Math.min(turn, 90 - turn) <= AXIS_TOLERANCE;
}

/** The target lines that `position` sits on (to a hundredth), rounded the way `snapAxis` rounds its guides. */
function linesAt(position: number, lines: readonly number[]): number[] {
  const found = new Set<number>();
  for (const line of lines) {
    if (Math.abs(line - position) > GUIDE_TOLERANCE) continue;
    const rounded = Math.round(line * 100) / 100;
    found.add(rounded === 0 ? 0 : rounded);
  }
  return [...found];
}

/**
 * The lines the two edges that meet at `corner` sit on. The opposite edges are not asked about, so a line
 * they happen to lie on gets no guide. A frame that is not square to the canvas has none.
 */
export function cornerGuides(frame: Frame, corner: Corner, targets: SnapTargets): GuideLines {
  if (!isAxisAligned(frame.rotation) || !(frame.width > 0) || !(frame.height > 0)) return { guidesX: [], guidesY: [] };
  const { sx, sy } = cornerSigns(corner);
  const point = toCanvas(frame, { x: (sx * frame.width) / 2, y: (sy * frame.height) / 2 });
  return { guidesX: linesAt(point.x, targets.xs), guidesY: linesAt(point.y, targets.ys) };
}

/** The lines the `side` edge sits on: vertical lines for an edge that runs up and down on the canvas, horizontal ones otherwise. */
export function sideGuides(frame: Frame, side: EdgeSide, targets: SnapTargets): GuideLines {
  if (!isAxisAligned(frame.rotation) || !(frame.width > 0) || !(frame.height > 0)) return { guidesX: [], guidesY: [] };
  const normal = SIDE_NORMALS[side];
  const middle = toCanvas(frame, { x: (normal.x * frame.width) / 2, y: (normal.y * frame.height) / 2 });
  // The edge moves along its normal, so it is the x of a vertical edge and the y of a horizontal one that can sit on a line.
  const heading = rotatePoint(normal, frame.rotation);
  return Math.abs(heading.x) > Math.abs(heading.y) ? { guidesX: linesAt(middle.x, targets.xs), guidesY: [] } : { guidesX: [], guidesY: linesAt(middle.y, targets.ys) };
}

/**
 * `scaleFromCorner`, with the two edges that meet at the dragged corner snapping to `targets`. The pointer
 * asks for a width; a line within `threshold` of where that puts an edge pulls the frame to the width that
 * sits the edge on it. When both edges are near a line the nearer one wins and the other lands where the
 * shape puts it, so the aspect ratio never changes. A line the frame cannot reach, past its width limits,
 * is not snapped to. Scaling from the centre does not snap.
 */
export function snapScaleFromCorner(frame: Frame, corner: Corner, pointer: Point, limits: ScaleLimits, targets: SnapTargets, threshold: number): Frame {
  const plain = scaleFromCorner(frame, corner, pointer, limits);
  const reach = Number.isFinite(threshold) ? threshold : 0;
  if (limits.fromCentre === true || !(reach > 0) || !isAxisAligned(frame.rotation) || !(frame.width > 0) || !(frame.height > 0) || !finitePoint(pointer)) return plain;
  const { sx, sy } = cornerSigns(corner);
  const anchor = toCanvas(frame, { x: (-sx * frame.width) / 2, y: (-sy * frame.height) / 2 });
  // Whatever the rotation, the dragged corner sits at `anchor + width × rate` on the canvas.
  const rate = rotatePoint({ x: sx, y: (sy * frame.height) / frame.width }, frame.rotation);
  const asked = requestedWidth(frame, corner, pointer, false);
  const smallest = Math.min(limits.minWidth, limits.maxWidth);
  const axes = [
    { lines: targets.xs, start: anchor.x, rate: rate.x },
    { lines: targets.ys, start: anchor.y, rate: rate.y },
  ];
  let best: { width: number; gap: number } | null = null;
  for (const axis of axes) {
    if (Math.abs(axis.rate) < MIN_RATE) continue;
    const now = axis.start + asked * axis.rate;
    for (const line of axis.lines) {
      const gap = line - now;
      if (Math.abs(gap) > reach || (best !== null && Math.abs(gap) >= Math.abs(best.gap))) continue;
      const width = (line - axis.start) / axis.rate;
      if (!(width > 0 && width >= smallest - REACH_TOLERANCE && width <= limits.maxWidth + REACH_TOLERANCE)) continue;
      best = { width, gap };
    }
  }
  if (best === null) return plain;
  return anchoredFrame(frame, corner, Math.min(limits.maxWidth, Math.max(smallest, best.width)));
}

/**
 * Where a side handle dragged to `extent` (the frame's new width for left and right, its new height for top
 * and bottom) ends up once the moving edge snaps to `targets` within `threshold`. `range` is the smallest
 * and largest extent the edit can take; a line outside it cannot be reached, so it is not snapped to.
 * Returns `extent` itself when nothing snaps.
 */
export function snapSideExtent(frame: Frame, side: EdgeSide, extent: number, range: { min: number; max: number }, targets: SnapTargets, threshold: number): number {
  const reach = Number.isFinite(threshold) ? threshold : 0;
  if (!(reach > 0) || !Number.isFinite(extent) || !isAxisAligned(frame.rotation) || !(frame.width > 0) || !(frame.height > 0)) return extent;
  const normal = SIDE_NORMALS[side];
  // The side opposite the one dragged stays where it is; the extent is measured from the middle of it.
  const fixed = toCanvas(frame, { x: (-normal.x * frame.width) / 2, y: (-normal.y * frame.height) / 2 });
  const heading = rotatePoint(normal, frame.rotation);
  const vertical = Math.abs(heading.x) > Math.abs(heading.y);
  const lines = vertical ? targets.xs : targets.ys;
  const start = vertical ? fixed.x : fixed.y;
  const rate = vertical ? heading.x : heading.y;
  const now = start + extent * rate;
  let best: { extent: number; gap: number } | null = null;
  for (const line of lines) {
    const gap = line - now;
    if (Math.abs(gap) > reach || (best !== null && Math.abs(gap) >= Math.abs(best.gap))) continue;
    const wanted = (line - start) / rate;
    if (!(wanted > 0 && wanted >= range.min - REACH_TOLERANCE && wanted <= range.max + REACH_TOLERANCE)) continue;
    best = { extent: wanted, gap };
  }
  return best === null ? extent : best.extent;
}

// ---------------------------------------------------------------------------------------------
// Align and distribute
// ---------------------------------------------------------------------------------------------

export type AlignEdge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

/** The shift that moves each box to the `edge` of `reference`, in the order given. */
export function alignDeltas(boxes: readonly Box[], edge: AlignEdge, reference: Box): Point[] {
  const centre = boxCentre(reference);
  return boxes.map((box) => {
    const middle = boxCentre(box);
    switch (edge) {
      case 'left':
        return { x: reference.minX - box.minX, y: 0 };
      case 'centre':
        return { x: centre.x - middle.x, y: 0 };
      case 'right':
        return { x: reference.maxX - box.maxX, y: 0 };
      case 'top':
        return { x: 0, y: reference.minY - box.minY };
      case 'middle':
        return { x: 0, y: centre.y - middle.y };
      case 'bottom':
        return { x: 0, y: reference.maxY - box.maxY };
    }
  });
}

/**
 * Spreads three or more boxes along an axis so the gaps between neighbours are equal. The two outer
 * boxes stay where they are. Returns one shift along the axis for each box, in the order given;
 * fewer than three boxes give zeros.
 */
export function distributeDeltas(boxes: readonly Box[], axis: DistributeAxis): number[] {
  const deltas = boxes.map(() => 0);
  if (boxes.length < 3) return deltas;
  const horizontal = axis === 'horizontal';
  const start = (box: Box) => (horizontal ? box.minX : box.minY);
  const end = (box: Box) => (horizontal ? box.maxX : box.maxY);
  const order = boxes.map((_, index) => index).sort((a, b) => {
    const boxA = boxes[a];
    const boxB = boxes[b];
    if (!boxA || !boxB) return 0;
    return start(boxA) + end(boxA) - (start(boxB) + end(boxB)) || a - b;
  });
  const first = boxes[order[0] ?? 0];
  const last = boxes[order[order.length - 1] ?? 0];
  if (!first || !last) return deltas;
  const total = order.reduce((sum, index) => {
    const box = boxes[index];
    return box ? sum + (end(box) - start(box)) : sum;
  }, 0);
  const gap = (end(last) - start(first) - total) / (order.length - 1);
  let cursor = start(first);
  for (const index of order) {
    const box = boxes[index];
    if (!box) continue;
    deltas[index] = cursor - start(box);
    cursor += end(box) - start(box) + gap;
  }
  return deltas;
}
