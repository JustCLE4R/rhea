import { describe, expect, it } from 'vitest';
import {
  alignDeltas,
  bearing,
  boxCentre,
  boxFromPoints,
  boxesIntersect,
  cornerGuides,
  distributeDeltas,
  frameBounds,
  frameCorners,
  isAxisAligned,
  pointInFrame,
  rotatePoint,
  scaleFromCorner,
  sideGuides,
  snapAngle,
  snapBox,
  snapScaleFromCorner,
  snapSideExtent,
  snapTargets,
  toCanvas,
  toLocal,
  unionBounds,
  type Corner,
  type EdgeSide,
  type Frame,
  type Point,
  type SnapTargets,
} from './geometry';

const frame = (overrides: Partial<Frame> = {}): Frame => ({ x: 0, y: 0, width: 200, height: 100, rotation: 0, ...overrides });

describe('rotation and conversion', () => {
  it('rotates clockwise on screen, with y pointing down', () => {
    const turned = rotatePoint({ x: 1, y: 0 }, 90);
    expect(turned.x).toBeCloseTo(0, 9);
    expect(turned.y).toBeCloseTo(1, 9);
    expect(rotatePoint({ x: 3, y: 4 }, 0)).toEqual({ x: 3, y: 4 });
  });

  it('converts a point to the frame and back', () => {
    const rotated = frame({ x: 40, y: -30, rotation: 33 });
    const local = toLocal(rotated, { x: 100, y: 25 });
    const back = toCanvas(rotated, local);
    expect(back.x).toBeCloseTo(100, 9);
    expect(back.y).toBeCloseTo(25, 9);
  });

  it('puts the centre of a frame at the local origin', () => {
    const local = toLocal(frame({ x: 12, y: 34, rotation: 70 }), { x: 12, y: 34 });
    expect(local.x).toBeCloseTo(0, 9);
    expect(local.y).toBeCloseTo(0, 9);
  });
});

describe('corners and bounds', () => {
  it('lists corners top-left, top-right, bottom-right, bottom-left', () => {
    const corners = frameCorners(frame({ width: 100, height: 50 }));
    expect(corners).toEqual([
      { x: -50, y: -25 },
      { x: 50, y: -25 },
      { x: 50, y: 25 },
      { x: -50, y: 25 },
    ]);
  });

  it('turns the corners with the frame', () => {
    const [topLeft] = frameCorners(frame({ width: 100, height: 50, rotation: 90 }));
    expect(topLeft?.x).toBeCloseTo(25, 9);
    expect(topLeft?.y).toBeCloseTo(-50, 9);
  });

  it('bounds a frame at 0, 90 and 45 degrees', () => {
    expect(frameBounds(frame({ width: 100, height: 50 }))).toEqual({ minX: -50, minY: -25, maxX: 50, maxY: 25 });
    const turned = frameBounds(frame({ width: 100, height: 50, rotation: 90 }));
    expect(turned.maxX).toBeCloseTo(25, 9);
    expect(turned.maxY).toBeCloseTo(50, 9);
    const diagonal = frameBounds(frame({ width: 100, height: 100, rotation: 45 }));
    expect(diagonal.maxX).toBeCloseTo(70.7107, 3);
  });

  it('offsets bounds by the frame position', () => {
    expect(frameBounds(frame({ x: 10, y: 20, width: 100, height: 50 }))).toEqual({ minX: -40, minY: -5, maxX: 60, maxY: 45 });
  });

  it('unites boxes, and gives null for none', () => {
    expect(unionBounds([])).toBeNull();
    expect(
      unionBounds([
        { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        { minX: -5, minY: 4, maxX: 3, maxY: 20 },
      ]),
    ).toEqual({ minX: -5, minY: 0, maxX: 10, maxY: 20 });
  });

  it('finds a box centre, intersections and a box between any two corners', () => {
    expect(boxCentre({ minX: 0, minY: 10, maxX: 10, maxY: 30 })).toEqual({ x: 5, y: 20 });
    const a = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(boxesIntersect(a, { minX: 5, minY: 5, maxX: 15, maxY: 15 })).toBe(true);
    expect(boxesIntersect(a, { minX: 10, minY: 0, maxX: 20, maxY: 10 })).toBe(false);
    expect(boxesIntersect(a, { minX: 11, minY: 0, maxX: 20, maxY: 10 })).toBe(false);
    expect(boxFromPoints({ x: 10, y: 2 }, { x: -4, y: 8 })).toEqual({ minX: -4, minY: 2, maxX: 10, maxY: 8 });
  });
});

describe('hit testing', () => {
  it('hits inside an unrotated rectangle and misses outside', () => {
    expect(pointInFrame(frame(), { x: 99, y: 49 })).toBe(true);
    expect(pointInFrame(frame(), { x: 101, y: 0 })).toBe(false);
    expect(pointInFrame(frame(), { x: 0, y: -51 })).toBe(false);
  });

  it('respects rotation: a wide frame turned 90 degrees is tall', () => {
    const tall = frame({ width: 200, height: 20, rotation: 90 });
    expect(pointInFrame(tall, { x: 0, y: 90 })).toBe(true);
    expect(pointInFrame(tall, { x: 90, y: 0 })).toBe(false);
  });

  it('respects the frame position and a 45 degree turn', () => {
    const diamond = frame({ x: 100, y: 100, width: 100, height: 100, rotation: 45 });
    expect(pointInFrame(diamond, { x: 100, y: 100 + 65 })).toBe(true);
    expect(pointInFrame(diamond, { x: 100 + 49, y: 100 + 49 })).toBe(false);
  });

  it('treats an ellipse as round at the corners', () => {
    const corner = { x: 95, y: 45 };
    expect(pointInFrame(frame(), corner, 'rectangle')).toBe(true);
    expect(pointInFrame(frame(), corner, 'ellipse')).toBe(false);
    expect(pointInFrame(frame(), { x: 0, y: 0 }, 'ellipse')).toBe(true);
    expect(pointInFrame(frame(), { x: 99, y: 0 }, 'ellipse')).toBe(true);
  });

  it('treats a rounded rectangle as cut at the corners', () => {
    const corner = { x: 99, y: 49 };
    expect(pointInFrame(frame(), corner, 'rounded', 30)).toBe(false);
    expect(pointInFrame(frame(), { x: 99, y: 0 }, 'rounded', 30)).toBe(true);
    expect(pointInFrame(frame(), corner, 'rounded', 0)).toBe(true);
    // A radius larger than half the frame cannot cut more than a full ellipse-like corner.
    expect(pointInFrame(frame(), { x: 0, y: 0 }, 'rounded', 5000)).toBe(true);
  });

  it('never hits with a bad point or an empty frame', () => {
    expect(pointInFrame(frame(), { x: Number.NaN, y: 0 })).toBe(false);
    expect(pointInFrame(frame(), { x: 0, y: Number.POSITIVE_INFINITY })).toBe(false);
    expect(pointInFrame(frame({ width: 0 }), { x: 0, y: 0 })).toBe(false);
    expect(pointInFrame(frame({ height: -5 }), { x: 0, y: 0 })).toBe(false);
  });
});

describe('scaling from a corner', () => {
  const limits = { minWidth: 16, maxWidth: 16384 };

  it('follows the pointer along the diagonal and keeps the opposite corner', () => {
    const result = scaleFromCorner(frame(), 'se', { x: 200, y: 100 }, limits);
    // The pointer is at local (200, 100): the diagonal from (-100, -50) is 1.5 times longer.
    expect(result.width).toBeCloseTo(300, 9);
    expect(result.height).toBeCloseTo(150, 9);
    expect(result.x).toBeCloseTo(50, 9);
    expect(result.y).toBeCloseTo(25, 9);
    const [topLeft] = frameCorners(result);
    expect(topLeft?.x).toBeCloseTo(-100, 9);
    expect(topLeft?.y).toBeCloseTo(-50, 9);
  });

  it('keeps the aspect ratio however the pointer moves off the diagonal', () => {
    const result = scaleFromCorner(frame(), 'se', { x: 250, y: 10 }, limits);
    expect(result.width / result.height).toBeCloseTo(2, 9);
  });

  it('works from every corner and keeps the opposite one still', () => {
    const corners: Corner[] = ['nw', 'ne', 'se', 'sw'];
    const opposite: Record<Corner, number> = { nw: 2, ne: 3, se: 0, sw: 1 };
    for (const corner of corners) {
      const start = frame({ x: 30, y: -20, rotation: 25 });
      const corner0 = frameCorners(start);
      const dragged = frameCorners(start)[corners.indexOf(corner)];
      if (!dragged) throw new Error('missing corner');
      const result = scaleFromCorner(start, corner, { x: dragged.x * 1.2, y: dragged.y * 1.2 }, limits);
      const after = frameCorners(result)[opposite[corner]];
      const before = corner0[opposite[corner]];
      expect(after?.x).toBeCloseTo(before?.x ?? 0, 6);
      expect(after?.y).toBeCloseTo(before?.y ?? 0, 6);
      expect(result.rotation).toBe(25);
      expect(result.width / result.height).toBeCloseTo(2, 9);
    }
  });

  it('scales a rotated frame about the opposite corner', () => {
    const start = frame({ rotation: 90 });
    const [topLeft, , bottomRight] = frameCorners(start);
    if (!topLeft || !bottomRight) throw new Error('missing corners');
    const result = scaleFromCorner(start, 'se', { x: bottomRight.x * 2 - topLeft.x, y: bottomRight.y * 2 - topLeft.y }, limits);
    expect(result.width).toBeCloseTo(400, 6);
    const [newTopLeft] = frameCorners(result);
    expect(newTopLeft?.x).toBeCloseTo(topLeft.x, 6);
    expect(newTopLeft?.y).toBeCloseTo(topLeft.y, 6);
  });

  it('scales about the centre when asked', () => {
    const result = scaleFromCorner(frame({ x: 10, y: 20 }), 'se', { x: 10 + 200, y: 20 + 100 }, { ...limits, fromCentre: true });
    expect(result.x).toBeCloseTo(10, 9);
    expect(result.y).toBeCloseTo(20, 9);
    expect(result.width).toBeCloseTo(400, 9);
    expect(result.height).toBeCloseTo(200, 9);
  });

  it('stops at the smallest and largest width', () => {
    expect(scaleFromCorner(frame(), 'se', { x: -500, y: -500 }, limits).width).toBe(16);
    expect(scaleFromCorner(frame(), 'se', { x: 1e9, y: 1e9 }, limits).width).toBe(16384);
    expect(scaleFromCorner(frame(), 'se', { x: 100, y: 50 }, { minWidth: 500, maxWidth: 400 }).width).toBe(400);
  });

  it('leaves the frame alone for a bad pointer or an empty frame', () => {
    const start = frame();
    expect(scaleFromCorner(start, 'se', { x: Number.NaN, y: 0 }, limits)).toBe(start);
    expect(scaleFromCorner(frame({ width: 0 }), 'se', { x: 10, y: 10 }, limits).width).toBe(0);
  });
});

describe('rotation handle', () => {
  it('measures the bearing from straight up, clockwise', () => {
    const centre = { x: 0, y: 0 };
    expect(bearing(centre, { x: 0, y: -10 })).toBeCloseTo(0, 9);
    expect(bearing(centre, { x: 10, y: 0 })).toBeCloseTo(90, 9);
    expect(bearing(centre, { x: 0, y: 10 })).toBeCloseTo(180, 9);
    expect(bearing(centre, { x: -10, y: 0 })).toBeCloseTo(-90, 9);
  });

  it('gives 0 for the same point or a bad one', () => {
    expect(bearing({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
    expect(bearing({ x: Number.NaN, y: 0 }, { x: 1, y: 1 })).toBe(0);
  });

  it('snaps to multiples of the step and never returns -0', () => {
    expect(snapAngle(7)).toBe(0);
    expect(snapAngle(8)).toBe(15);
    expect(snapAngle(44)).toBe(45);
    expect(snapAngle(-7.4)).toBe(0);
    expect(Object.is(snapAngle(-7.4), -0)).toBe(false);
    expect(snapAngle(100, 45)).toBe(90);
    expect(snapAngle(20, 0)).toBe(0);
    expect(snapAngle(Number.NaN)).toBe(0);
  });
});

describe('snapping', () => {
  const canvas = { width: 1000, height: 800 };
  const box = (minX: number, minY: number, width: number, height: number) => ({ minX, minY, maxX: minX + width, maxY: minY + height });

  it('lists the canvas lines and the edges and centres of the other boxes', () => {
    const targets = snapTargets([box(100, 50, 40, 20)], canvas.width, canvas.height);
    expect(targets.xs).toEqual([-500, 0, 500, 100, 120, 140]);
    expect(targets.ys).toEqual([-400, 0, 400, 50, 60, 70]);
  });

  it('snaps the centre of a box to the canvas centre within the threshold', () => {
    const targets = snapTargets([], canvas.width, canvas.height);
    const result = snapBox(box(-47, -100, 100, 50), targets, 8);
    // The box's centre x is 3: it moves by -3 onto the centre line.
    expect(result.dx).toBe(-3);
    expect(result.guidesX).toEqual([0]);
    expect(result.dy).toBe(0);
    expect(result.guidesY).toEqual([]);
  });

  it('does not snap beyond the threshold', () => {
    const targets = snapTargets([], canvas.width, canvas.height);
    const result = snapBox(box(-40, -100, 100, 50), targets, 8);
    expect(result.dx).toBe(0);
    expect(result.guidesX).toEqual([]);
  });

  it('snaps an edge to another layer and picks the closest pair', () => {
    const targets = snapTargets([box(200, 0, 100, 100)], canvas.width, canvas.height);
    // The moving box's right edge is at 197: the other box's left edge (200) is 3 away; its centre line (250) is far.
    const result = snapBox(box(97, 300, 100, 100), targets, 8);
    expect(result.dx).toBe(3);
    expect(result.guidesX).toContain(200);
  });

  it('snaps both axes at once and reports every line it sits on', () => {
    const targets = snapTargets([box(-50, -50, 100, 100)], canvas.width, canvas.height);
    const result = snapBox(box(-52, -53, 100, 100), targets, 8);
    expect(result.dx).toBe(2);
    expect(result.dy).toBe(3);
    // The box now sits exactly on the other box and on the centre lines.
    expect(result.guidesX).toEqual(expect.arrayContaining([0, -50, 50]));
    expect(result.guidesY).toEqual(expect.arrayContaining([0, -50, 50]));
  });

  it('does not move a box with a zero, negative or bad threshold', () => {
    const targets = snapTargets([], canvas.width, canvas.height);
    // The box's centre is 3 px from the centre line: only a threshold of 3 or more would snap it.
    for (const threshold of [0, -5, Number.NaN]) {
      expect(snapBox(box(-47, 0, 100, 50), targets, threshold).dx).toBe(0);
    }
    expect(snapBox(box(-47, 0, 100, 50), targets, 3).dx).toBe(-3);
  });
});

// ---------------------------------------------------------------------------------------------
// Snapping while resizing (D74)
// ---------------------------------------------------------------------------------------------

const CORNERS: Corner[] = ['nw', 'ne', 'se', 'sw'];
const CORNER_INDEX: Record<Corner, number> = { nw: 0, ne: 1, se: 2, sw: 3 };
const OPPOSITE: Record<Corner, Corner> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };
/** Which way each corner lies from the centre: +1 for the right and the bottom. */
const SIGNS: Record<Corner, { sx: number; sy: number }> = { nw: { sx: -1, sy: -1 }, ne: { sx: 1, sy: -1 }, se: { sx: 1, sy: 1 }, sw: { sx: -1, sy: 1 } };

function cornerOf(target: Frame, corner: Corner): Point {
  const point = frameCorners(target)[CORNER_INDEX[corner]];
  if (!point) throw new Error('missing corner');
  return point;
}

/** Lines to snap to: vertical ones by their x, horizontal ones by their y. */
const lines = (xs: number[], ys: number[] = []): SnapTargets => ({ xs, ys });

/** Where a pointer sits when it asks for `width` by dragging `corner`: on that corner's diagonal, whatever the rotation. */
function pointerFor(target: Frame, corner: Corner, width: number): Point {
  const { sx, sy } = SIGNS[corner];
  return toCanvas(target, { x: sx * (width - target.width / 2), y: sy * ((width * target.height) / target.width - target.height / 2) });
}

describe('which rotations count as square', () => {
  it('accepts a multiple of 90°, give or take a hundredth of a degree', () => {
    for (const rotation of [0, 90, 180, -90, -180, 270, 360, -270, 0.005, 89.995, 180.009]) expect(isAxisAligned(rotation)).toBe(true);
  });

  it('rejects any other angle, and a bad number', () => {
    for (const rotation of [0.02, 30, 45, 89.9, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(isAxisAligned(rotation)).toBe(false);
  });
});

describe('snapping a corner while scaling', () => {
  // The default frame is 200 × 100 at the origin, so a corner's diagonal moves 1 across for every 0.5 down.
  const limits = { minWidth: 16, maxWidth: 16384 };
  const plain = (corner: Corner, width: number) => scaleFromCorner(frame(), corner, pointerFor(frame(), corner, width), limits);

  it.each(CORNERS)('snaps the vertical edge at the %s corner onto a line and keeps the opposite corner still', (corner) => {
    const { sx, sy } = SIGNS[corner];
    // At a width of 400 the dragged corner is at (300, 150) from the centre, mirrored for the other corners.
    const targets = lines([sx * 300]);
    const result = snapScaleFromCorner(frame(), corner, pointerFor(frame(), corner, 397), limits, targets, 8);
    expect(result.width).toBeCloseTo(400, 9);
    expect(result.height).toBeCloseTo(200, 9);
    expect(cornerOf(result, corner).x).toBeCloseTo(sx * 300, 9);
    expect(cornerOf(result, corner).y).toBeCloseTo(sy * 150, 9);
    expect(cornerOf(result, OPPOSITE[corner]).x).toBeCloseTo(-sx * 100, 9);
    expect(cornerOf(result, OPPOSITE[corner]).y).toBeCloseTo(-sy * 50, 9);
    expect(cornerGuides(result, corner, targets)).toEqual({ guidesX: [sx * 300], guidesY: [] });
  });

  it.each(CORNERS)('snaps the horizontal edge at the %s corner onto a line, wherever the pointer is off the diagonal', (corner) => {
    const { sx, sy } = SIGNS[corner];
    const targets = lines([], [sy * 150]);
    // Only the pointer's place along the diagonal counts, so 40 to the side changes nothing.
    const onDiagonal = pointerFor(frame(), corner, 397);
    const pointer = { x: onDiagonal.x - 20 * sy, y: onDiagonal.y + 40 * sx };
    const result = snapScaleFromCorner(frame(), corner, pointer, limits, targets, 8);
    expect(result.width).toBeCloseTo(400, 9);
    expect(cornerOf(result, OPPOSITE[corner]).x).toBeCloseTo(-sx * 100, 9);
    expect(cornerOf(result, OPPOSITE[corner]).y).toBeCloseTo(-sy * 50, 9);
    expect(cornerGuides(result, corner, targets)).toEqual({ guidesX: [], guidesY: [sy * 150] });
  });

  it('lets the nearer edge win and puts the other where the shape puts it', () => {
    // At a width of 400 the dragged corner's x is 300; at 396 its y is 148.
    const targets = lines([300], [148]);
    // Asking for 398 puts the corner at (298, 149): 2 from the x line, 1 from the y line.
    const nearY = snapScaleFromCorner(frame(), 'se', pointerFor(frame(), 'se', 398), limits, targets, 8);
    expect(nearY.width).toBeCloseTo(396, 9);
    expect(frameBounds(nearY).maxX).toBeCloseTo(296, 9);
    expect(cornerGuides(nearY, 'se', targets)).toEqual({ guidesX: [], guidesY: [148] });
    // Asking for 399.4 puts it at (299.4, 149.7): 0.6 from the x line, 1.7 from the y line.
    const nearX = snapScaleFromCorner(frame(), 'se', pointerFor(frame(), 'se', 399.4), limits, targets, 8);
    expect(nearX.width).toBeCloseTo(400, 9);
    expect(frameBounds(nearX).maxY).toBeCloseTo(150, 9);
    expect(cornerGuides(nearX, 'se', targets)).toEqual({ guidesX: [300], guidesY: [] });
  });

  it('puts both edges on their lines when one width does both, and draws both guides', () => {
    const targets = lines([300], [150]);
    const result = snapScaleFromCorner(frame(), 'se', pointerFor(frame(), 'se', 397), limits, targets, 8);
    expect(result.width).toBeCloseTo(400, 9);
    expect(cornerGuides(result, 'se', targets)).toEqual({ guidesX: [300], guidesY: [150] });
  });

  it('asks only the edges that move: a line the fixed edges lie on neither pulls nor gets a guide', () => {
    // The opposite edges are at x = -100 and y = -50, and the centre lines at 0; the dragged corner is at (200, 100).
    const targets = lines([-100, 0], [-50, 0]);
    const asked = pointerFor(frame(), 'se', 300);
    const result = snapScaleFromCorner(frame(), 'se', asked, limits, targets, 8);
    expect(result).toEqual(scaleFromCorner(frame(), 'se', asked, limits));
    expect(cornerGuides(result, 'se', targets)).toEqual({ guidesX: [], guidesY: [] });
  });

  it('does nothing when no line is within the threshold', () => {
    const asked = pointerFor(frame(), 'se', 397);
    expect(snapScaleFromCorner(frame(), 'se', asked, limits, lines([312], [160]), 8)).toEqual(plain('se', 397));
    // The same line is in reach of a wider threshold.
    expect(snapScaleFromCorner(frame(), 'se', asked, limits, lines([312]), 20).width).toBeCloseTo(412, 9);
  });

  it('never snaps past the size limits, and skips a line it cannot reach', () => {
    const asked = pointerFor(frame(), 'se', 397);
    const line = lines([300]); // a width of 400
    expect(snapScaleFromCorner(frame(), 'se', asked, { minWidth: 16, maxWidth: 398 }, line, 8).width).toBeCloseTo(397, 9);
    expect(snapScaleFromCorner(frame(), 'se', asked, { minWidth: 16, maxWidth: 402 }, line, 8).width).toBeCloseTo(400, 9);
    expect(snapScaleFromCorner(frame(), 'se', asked, { minWidth: 16, maxWidth: 400 }, line, 8).width).toBeCloseTo(400, 9);
    // The pointer asks for 152; a line 4 away would need a width of 148, below the smallest of 150.
    const small = { minWidth: 150, maxWidth: 16384 };
    const near = pointerFor(frame(), 'se', 152);
    expect(snapScaleFromCorner(frame(), 'se', near, small, lines([48]), 8).width).toBeCloseTo(152, 9);
    // The unreachable line is skipped, not the whole drag: a reachable one a little further off still snaps.
    expect(snapScaleFromCorner(frame(), 'se', near, small, lines([48, 57]), 8).width).toBeCloseTo(157, 9);
  });

  it('snaps a frame turned a quarter turn by its edges as they sit on the canvas', () => {
    // Turned 90°, the se corner is the bottom-left one: its anchor is the top-right corner at (50, -100).
    const turned = frame({ rotation: 90 });
    const down = lines([], [300]);
    const resultDown = snapScaleFromCorner(turned, 'se', pointerFor(turned, 'se', 397), limits, down, 8);
    expect(resultDown.width).toBeCloseTo(400, 9);
    expect(frameBounds(resultDown).maxY).toBeCloseTo(300, 9);
    expect(cornerGuides(resultDown, 'se', down)).toEqual({ guidesX: [], guidesY: [300] });
    // Upside down, the same corner is at the top left.
    const upside = frame({ rotation: 180 });
    const left = lines([-300]);
    const resultLeft = snapScaleFromCorner(upside, 'se', pointerFor(upside, 'se', 397), limits, left, 8);
    expect(resultLeft.width).toBeCloseTo(400, 9);
    expect(frameBounds(resultLeft).minX).toBeCloseTo(-300, 9);
    expect(cornerGuides(resultLeft, 'se', left)).toEqual({ guidesX: [-300], guidesY: [] });
    // And at 270° (-90°) it is the top right.
    const back = frame({ rotation: -90 });
    const up = lines([], [-300]);
    const resultUp = snapScaleFromCorner(back, 'se', pointerFor(back, 'se', 397), limits, up, 8);
    expect(resultUp.width).toBeCloseTo(400, 9);
    expect(frameBounds(resultUp).minY).toBeCloseTo(-300, 9);
    expect(cornerGuides(resultUp, 'se', up)).toEqual({ guidesX: [], guidesY: [-300] });
  });

  it('does not snap a frame at any other angle, and draws no guide for it', () => {
    for (const rotation of [30, 45, 89, -60]) {
      const tilted = frame({ rotation });
      const asked = pointerFor(tilted, 'se', 397);
      const unsnapped = scaleFromCorner(tilted, 'se', asked, limits);
      const corner = cornerOf(unsnapped, 'se');
      // A line 3 from where the corner lands, on each axis: in reach of the threshold, but the frame is tilted.
      const result = snapScaleFromCorner(tilted, 'se', asked, limits, lines([corner.x + 3], [corner.y + 3]), 8);
      expect(result).toEqual(unsnapped);
      expect(cornerGuides(result, 'se', lines([corner.x], [corner.y]))).toEqual({ guidesX: [], guidesY: [] });
    }
    // The control: the same kind of line does pull a frame that is square to the canvas.
    const straight = frame();
    const asked = pointerFor(straight, 'se', 397);
    const corner = cornerOf(scaleFromCorner(straight, 'se', asked, limits), 'se');
    expect(snapScaleFromCorner(straight, 'se', asked, limits, lines([corner.x + 3]), 8).width).toBeCloseTo(400, 9);
  });

  it('counts a hair off square as square, and a hundredth of a degree more as tilted', () => {
    const near = frame({ rotation: 0.005 });
    expect(snapScaleFromCorner(near, 'se', pointerFor(near, 'se', 397), limits, lines([300]), 8).width).toBeCloseTo(400, 1);
    const tilted = frame({ rotation: 0.02 });
    expect(snapScaleFromCorner(tilted, 'se', pointerFor(tilted, 'se', 397), limits, lines([300]), 8).width).toBeCloseTo(397, 6);
  });

  it('never snaps when scaling from the centre (Alt)', () => {
    const asked = pointerFor(frame(), 'se', 397);
    const options = { ...limits, fromCentre: true };
    expect(snapScaleFromCorner(frame(), 'se', asked, options, lines([300], [150]), 8)).toEqual(scaleFromCorner(frame(), 'se', asked, options));
  });

  it('gives the plain result for a bad pointer, a bad threshold or an empty frame', () => {
    const targets = lines([300], [150]);
    const asked = pointerFor(frame(), 'se', 397);
    for (const threshold of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(snapScaleFromCorner(frame(), 'se', asked, limits, targets, threshold)).toEqual(scaleFromCorner(frame(), 'se', asked, limits));
    }
    const start = frame();
    expect(snapScaleFromCorner(start, 'se', { x: Number.NaN, y: 0 }, limits, targets, 8)).toBe(start);
    expect(snapScaleFromCorner(frame({ width: 0 }), 'se', asked, limits, targets, 8).width).toBe(0);
    expect(snapScaleFromCorner(frame({ height: 0 }), 'se', asked, limits, targets, 8).height).toBe(0);
  });

  it('keeps the shape and the opposite corner for every pointer, and a snap always leaves an edge on a line', () => {
    const targets = snapTargets(
      [
        { minX: 60, minY: 40, maxX: 160, maxY: 140 },
        { minX: -300, minY: -200, maxX: -200, maxY: -120 },
      ],
      1000,
      800,
    );
    for (const rotation of [0, 90, 180, -90, 30]) {
      for (const corner of CORNERS) {
        for (let x = -450; x <= 450; x += 37) {
          for (let y = -350; y <= 350; y += 41) {
            const start = frame({ x: 20, y: -10, rotation });
            const result = snapScaleFromCorner(start, corner, { x, y }, limits, targets, 8);
            expect(result.height / result.width).toBeCloseTo(0.5, 9);
            const before = cornerOf(start, OPPOSITE[corner]);
            const after = cornerOf(result, OPPOSITE[corner]);
            expect(after.x).toBeCloseTo(before.x, 6);
            expect(after.y).toBeCloseTo(before.y, 6);
            const unsnapped = scaleFromCorner(start, corner, { x, y }, limits);
            if (Math.abs(result.width - unsnapped.width) > 1e-9) {
              // A snap moved the frame: one of the edges that moved now sits on a line.
              const guides = cornerGuides(result, corner, targets);
              expect(guides.guidesX.length + guides.guidesY.length).toBeGreaterThan(0);
            }
            if (rotation === 30) expect(result).toEqual(unsnapped);
          }
        }
      }
    }
  });
});

describe('snapping a side while trimming', () => {
  // The default frame is 200 × 100 at the origin: its edges are at x = ±100 and y = ±50. An extent is the
  // frame's new width (left, right) or height (top, bottom), measured from the side that stays.
  const range = { min: 16, max: 16384 };
  const cases: { side: EdgeSide; targets: SnapTargets; raw: number; snapped: number }[] = [
    { side: 'right', targets: lines([250]), raw: 347, snapped: 350 },
    { side: 'left', targets: lines([-250]), raw: 346.5, snapped: 350 },
    { side: 'bottom', targets: lines([], [200]), raw: 253, snapped: 250 },
    { side: 'top', targets: lines([], [-200]), raw: 245, snapped: 250 },
  ];

  it.each(cases)('snaps the $side edge onto a line within the threshold', ({ side, targets, raw, snapped }) => {
    expect(snapSideExtent(frame(), side, raw, range, targets, 8)).toBeCloseTo(snapped, 9);
    // 12 away is beyond the threshold.
    expect(snapSideExtent(frame(), side, snapped - 12, range, targets, 8)).toBe(snapped - 12);
  });

  it('snaps to the nearest line, and ignores a line on the other axis', () => {
    // Lines at extents of 350 and 346; asking for 347.5 is 2.5 from the first and 1.5 from the second.
    expect(snapSideExtent(frame(), 'right', 347.5, range, lines([250, 246], [247.5]), 8)).toBeCloseTo(346, 9);
    expect(snapSideExtent(frame(), 'right', 347.5, range, lines([], [250]), 8)).toBe(347.5);
  });

  it('skips a line the edit cannot reach, but not a reachable one beyond it', () => {
    // The photo ends at an extent of 349: a line at 350 is out of reach. The one at 344 is 3 away and in reach.
    const photoEdge = { min: 16, max: 349 };
    expect(snapSideExtent(frame(), 'right', 347, photoEdge, lines([250]), 8)).toBe(347);
    expect(snapSideExtent(frame(), 'right', 347, photoEdge, lines([250, 244]), 8)).toBeCloseTo(344, 9);
    // The smallest extent is 200: a line at 198 is out of reach, and one at 206 is not.
    const smallest = { min: 200, max: 16384 };
    expect(snapSideExtent(frame(), 'right', 203, smallest, lines([98]), 8)).toBe(203);
    expect(snapSideExtent(frame(), 'right', 203, smallest, lines([98, 106]), 8)).toBeCloseTo(206, 9);
    // A line right at the limit is reached.
    expect(snapSideExtent(frame(), 'right', 347, photoEdge, lines([249]), 8)).toBeCloseTo(349, 9);
  });

  it('measures a turned frame as it sits on the canvas: at 90° the right-hand handle moves the bottom edge', () => {
    const turned = frame({ rotation: 90 });
    // The right side faces down; the left side (x = -100 before turning) is at the top, y = -100. A line at y = 250 is an extent of 350.
    expect(snapSideExtent(turned, 'right', 347, range, lines([], [250]), 8)).toBeCloseTo(350, 9);
    // A vertical line is no use to it.
    expect(snapSideExtent(turned, 'right', 347, range, lines([250]), 8)).toBe(347);
    // At 180° the right side faces left and the fixed left side is at x = 100.
    const upside = frame({ rotation: 180 });
    expect(snapSideExtent(upside, 'right', 347, range, lines([-250]), 8)).toBeCloseTo(350, 9);
    // At -90° the top side faces left, and the fixed bottom side is at x = 50.
    const back = frame({ rotation: -90 });
    expect(snapSideExtent(back, 'top', 247, range, lines([-200]), 8)).toBeCloseTo(250, 9);
  });

  it('does not snap a frame at any other angle', () => {
    for (const rotation of [30, 45, -60]) {
      const tilted = frame({ rotation });
      const edge = toCanvas(tilted, { x: 100, y: 0 });
      expect(snapSideExtent(tilted, 'right', 200, range, lines([edge.x + 2], [edge.y + 2]), 8)).toBe(200);
    }
    expect(snapSideExtent(frame({ rotation: 0.02 }), 'right', 347, range, lines([250]), 8)).toBe(347);
    expect(snapSideExtent(frame({ rotation: 0.005 }), 'right', 347, range, lines([250]), 8)).toBeCloseTo(350, 1);
  });

  it('returns the extent unchanged for a bad extent, a bad threshold or an empty frame', () => {
    const targets = lines([250]);
    expect(snapSideExtent(frame(), 'right', Number.NaN, range, targets, 8)).toBeNaN();
    for (const threshold of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) expect(snapSideExtent(frame(), 'right', 347, range, targets, threshold)).toBe(347);
    expect(snapSideExtent(frame({ width: 0 }), 'right', 347, range, targets, 8)).toBe(347);
    expect(snapSideExtent(frame({ height: 0 }), 'right', 347, range, targets, 8)).toBe(347);
    // A side that cannot move has one extent, and only a line at that very place can be "reached".
    const frozen = { min: 100, max: 100 };
    expect(snapSideExtent(frame(), 'right', 103, frozen, lines([250]), 8)).toBe(103);
    expect(snapSideExtent(frame(), 'right', 103, frozen, lines([0]), 8)).toBeCloseTo(100, 9);
  });
});

describe('guides for the edges that moved', () => {
  it('names the lines the two edges at a corner sit on, and nothing else', () => {
    const targets = lines([100, -100], [50, -50]);
    // The default frame's se corner is at (100, 50) and its nw corner at (-100, -50).
    expect(cornerGuides(frame(), 'se', targets)).toEqual({ guidesX: [100], guidesY: [50] });
    expect(cornerGuides(frame(), 'nw', targets)).toEqual({ guidesX: [-100], guidesY: [-50] });
    // Only one of its two edges is on a line.
    expect(cornerGuides(frame(), 'ne', lines([100], [10]))).toEqual({ guidesX: [100], guidesY: [] });
    // A hundredth of a unit off still sits on the line; a little more does not.
    expect(cornerGuides(frame({ x: 0.005 }), 'se', lines([100])).guidesX).toEqual([100]);
    expect(cornerGuides(frame({ x: 0.02 }), 'se', lines([100])).guidesX).toEqual([]);
    // A line is drawn at its own position, to a hundredth.
    expect(cornerGuides(frame({ x: 0.001 }), 'se', lines([100.004])).guidesX).toEqual([100]);
  });

  it('names the lines a side sits on, and only that side', () => {
    const targets = lines([100, -100, 0], [50, -50, 0]);
    // The right edge is at x = 100. The left edge's line, the centre line and every horizontal line are not its business.
    expect(sideGuides(frame(), 'right', targets)).toEqual({ guidesX: [100], guidesY: [] });
    expect(sideGuides(frame(), 'left', targets)).toEqual({ guidesX: [-100], guidesY: [] });
    expect(sideGuides(frame(), 'bottom', targets)).toEqual({ guidesX: [], guidesY: [50] });
    expect(sideGuides(frame(), 'top', targets)).toEqual({ guidesX: [], guidesY: [-50] });
    // Turned a quarter turn, the right-hand side is the bottom edge: a horizontal line.
    expect(sideGuides(frame({ rotation: 90 }), 'right', lines([100], [100]))).toEqual({ guidesX: [], guidesY: [100] });
    expect(sideGuides(frame({ x: 0.005 }), 'right', lines([100])).guidesX).toEqual([100]);
    expect(sideGuides(frame({ x: 0.02 }), 'right', lines([100])).guidesX).toEqual([]);
  });

  it('draws no guide for a frame that is not square to the canvas, or for an empty one', () => {
    const tilted = frame({ rotation: 30 });
    const corner = cornerOf(tilted, 'se');
    expect(cornerGuides(tilted, 'se', lines([corner.x], [corner.y]))).toEqual({ guidesX: [], guidesY: [] });
    const edge = toCanvas(tilted, { x: 100, y: 0 });
    expect(sideGuides(tilted, 'right', lines([edge.x], [edge.y]))).toEqual({ guidesX: [], guidesY: [] });
    expect(cornerGuides(frame({ width: 0 }), 'se', lines([0], [0]))).toEqual({ guidesX: [], guidesY: [] });
    expect(sideGuides(frame({ height: 0 }), 'right', lines([0], [0]))).toEqual({ guidesX: [], guidesY: [] });
  });

  it('reports a line at the centre as 0, never -0', () => {
    // The se corner is at (0, 0); a line a thousandth below zero rounds to -0 unless the guide takes care.
    const guides = cornerGuides(frame({ x: -100, y: -50 }), 'se', lines([-0.001], [-0.001]));
    expect(guides).toEqual({ guidesX: [0], guidesY: [0] });
  });
});

describe('align', () => {
  const boxes = [
    { minX: 0, minY: 0, maxX: 100, maxY: 50 },
    { minX: 30, minY: 100, maxX: 70, maxY: 200 },
  ];
  const reference = { minX: -20, minY: -10, maxX: 140, maxY: 210 };

  it('moves each box to the chosen edge of the reference', () => {
    expect(alignDeltas(boxes, 'left', reference)).toEqual([
      { x: -20, y: 0 },
      { x: -50, y: 0 },
    ]);
    expect(alignDeltas(boxes, 'right', reference)).toEqual([
      { x: 40, y: 0 },
      { x: 70, y: 0 },
    ]);
    expect(alignDeltas(boxes, 'centre', reference)).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(alignDeltas(boxes, 'top', reference)).toEqual([
      { x: 0, y: -10 },
      { x: 0, y: -110 },
    ]);
    expect(alignDeltas(boxes, 'bottom', reference)).toEqual([
      { x: 0, y: 160 },
      { x: 0, y: 10 },
    ]);
    expect(alignDeltas(boxes, 'middle', reference)).toEqual([
      { x: 0, y: 75 },
      { x: 0, y: -50 },
    ]);
  });

  it('gives nothing for no boxes', () => {
    expect(alignDeltas([], 'left', reference)).toEqual([]);
  });
});

describe('distribute', () => {
  const line = (...starts: [number, number][]) => starts.map(([start, size]) => ({ minX: start, minY: 0, maxX: start + size, maxY: 10 }));

  it('equalises the gaps and keeps the outer boxes', () => {
    const deltas = distributeDeltas(line([0, 10], [20, 10], [100, 10]), 'horizontal');
    // The span is 110 and the sizes add up to 30, so each gap is 40.
    expect(deltas).toEqual([0, 30, 0]);
  });

  it('returns one shift per box in the order given, whatever the order along the axis', () => {
    const deltas = distributeDeltas(line([100, 10], [0, 10], [20, 10]), 'horizontal');
    expect(deltas).toEqual([0, 0, 30]);
  });

  it('works with different sizes and along the vertical axis', () => {
    const tall = [
      { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      { minX: 0, minY: 12, maxX: 10, maxY: 62 },
      { minX: 0, minY: 200, maxX: 10, maxY: 220 },
    ];
    // Span 220, sizes 10 + 50 + 20 = 80, gap 70: the middle box starts at 80.
    expect(distributeDeltas(tall, 'vertical')).toEqual([0, 68, 0]);
  });

  it('does nothing for fewer than three boxes', () => {
    expect(distributeDeltas(line([0, 10], [50, 10]), 'horizontal')).toEqual([0, 0]);
    expect(distributeDeltas([], 'vertical')).toEqual([]);
  });
});
