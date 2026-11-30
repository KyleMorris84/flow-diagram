import { describe, expect, it } from 'vitest';
import { nearestFraction, pointAlong, roundedPath, routeOrthogonal, sidePoint, simplify, type RouteEnd } from './routing';
import type { Point, Rect, Side } from './types';

const box = (x: number, y: number, width = 120, height = 48): Rect => ({ x, y, width, height });
const end = (rect: Rect, side: Side): RouteEnd => ({ rect, side, point: sidePoint(rect, side) });

/** True if any segment of the route passes through the interior of the rect. */
function crosses(points: Point[], r: Rect): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    if (maxX > r.x + 0.5 && minX < r.x + r.width - 0.5 && maxY > r.y + 0.5 && minY < r.y + r.height - 0.5) return true;
  }
  return false;
}

const isOrthogonal = (points: Point[]) =>
  points.every((p, i) => i === 0 || p.x === points[i - 1].x || p.y === points[i - 1].y);

const bends = (points: Point[]) => points.length - 2;

describe('routeOrthogonal', () => {
  it('draws a straight line between facing, aligned shapes', () => {
    const a = box(0, 0);
    const b = box(300, 0);
    const { points } = routeOrthogonal(end(a, 'right'), end(b, 'left'));
    expect(points).toEqual([sidePoint(a, 'right'), sidePoint(b, 'left')]);
  });

  it('makes a centred Z when facing shapes are offset', () => {
    const a = box(0, 0);
    const b = box(320, 100);
    const { points } = routeOrthogonal(end(a, 'right'), end(b, 'left'));
    expect(bends(points)).toBe(2);
    // The vertical leg sits midway between the shapes.
    expect(points[1].x).toBe((120 + 320) / 2);
  });

  it('goes around the source when its pinned side faces away from the target', () => {
    const a = box(300, 0);
    const b = box(0, 0);
    // Source pinned to its right side, but the target is to the left at the same height.
    const { points } = routeOrthogonal(end(a, 'right'), end(b, 'right'));
    expect(isOrthogonal(points)).toBe(true);
    expect(crosses(points, a)).toBe(false);
    expect(crosses(points, b)).toBe(false);
    // Leaves rightwards, then loops back.
    expect(points[1].x).toBeGreaterThan(420);
  });

  it('never cuts through either shape, whichever sides are pinned', () => {
    const a = box(0, 0);
    const placements = [box(300, 0), box(-300, 0), box(0, 250), box(0, -250), box(260, 200), box(-260, -200), box(40, 90)];
    const sides: Side[] = ['top', 'right', 'bottom', 'left'];
    for (const b of placements) {
      for (const s of sides) {
        for (const t of sides) {
          const { points } = routeOrthogonal(end(a, s), end(b, t));
          expect(isOrthogonal(points)).toBe(true);
          // Allow the final/first few px where the arrow touches its own shape's side.
          const inner = (r: Rect): Rect => ({ x: r.x + 1, y: r.y + 1, width: r.width - 2, height: r.height - 2 });
          expect(crosses(points, inner(a)), `a ${s}→${t} ${JSON.stringify(b)}`).toBe(false);
          expect(crosses(points, inner(b)), `b ${s}→${t} ${JSON.stringify(b)}`).toBe(false);
        }
      }
    }
  });

  it('leaves and arrives straight out of the chosen sides', () => {
    const a = box(0, 0);
    const b = box(300, 200);
    const { points } = routeOrthogonal(end(a, 'top'), end(b, 'bottom'));
    expect(points[1].x).toBe(points[0].x);
    expect(points[1].y).toBeLessThan(points[0].y);
    const n = points.length;
    expect(points[n - 2].x).toBe(points[n - 1].x);
    expect(points[n - 2].y).toBeGreaterThan(points[n - 1].y);
  });

  it('prefers routes with fewer bends (lower cost)', () => {
    const a = box(0, 0);
    const b = box(300, 200);
    const facing = routeOrthogonal(end(a, 'right'), end(b, 'left'));
    const awkward = routeOrthogonal(end(a, 'left'), end(b, 'right'));
    expect(facing.cost).toBeLessThan(awkward.cost);
  });

  it('still returns a route when shapes overlap', () => {
    const { points } = routeOrthogonal(end(box(0, 0), 'right'), end(box(50, 10), 'left'));
    expect(points.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonal(points)).toBe(true);
  });
});

describe('simplify', () => {
  it('drops duplicate and collinear points', () => {
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });
});

describe('roundedPath', () => {
  it('rounds corners without overshooting short segments', () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 6 },
      ],
      10,
    );
    expect(d).toBe('M0,0 L97,0 Q100,0 100,3 L100,6');
  });
});

describe('pointAlong', () => {
  // Total length 20 + 100 + 180 = 300.
  const route = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 100 },
    { x: 200, y: 100 },
  ];

  it('measures by length along the whole route', () => {
    // The first segment is a short stub, so it reads as part of the vertical one after it.
    expect(pointAlong(route, 0)).toEqual({ x: 0, y: 0, orientation: 'vertical' });
    expect(pointAlong(route, 0.5)).toEqual({ x: 50, y: 100, orientation: 'horizontal' });
    expect(pointAlong(route, 0.2)).toEqual({ x: 20, y: 40, orientation: 'vertical' });
    expect(pointAlong(route, 1)).toEqual({ x: 200, y: 100, orientation: 'horizontal' });
  });

  it('moves smoothly as the route changes, instead of jumping between segments', () => {
    // The middle segment grows longer than the last: the label point barely moves.
    const before = pointAlong([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 99 }, { x: 200, y: 99 }], 0.5);
    const after = pointAlong([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 101 }, { x: 200, y: 101 }], 0.5);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
  });

  it('treats a small jog as part of the line around it, so labels stay above a nearly straight arrow', () => {
    const jog = [{ x: 0, y: 0 }, { x: 99, y: 0 }, { x: 99, y: 5 }, { x: 200, y: 5 }];
    expect(pointAlong(jog, 0.5).orientation).toBe('horizontal');
  });

  it('keeps its proportional place when the line stretches', () => {
    const short = pointAlong([{ x: 0, y: 0 }, { x: 100, y: 0 }], 0.25);
    const long = pointAlong([{ x: 0, y: 0 }, { x: 400, y: 0 }], 0.25);
    expect(short.x).toBe(25);
    expect(long.x).toBe(100);
  });
});

describe('nearestFraction', () => {
  const route = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 100 },
    { x: 200, y: 100 },
  ];

  it('finds the closest point on the route, as a fraction of its length', () => {
    expect(nearestFraction(route, { x: 50, y: 80 })).toBeCloseTo(0.5);
    expect(nearestFraction(route, { x: 60, y: 40 })).toBeCloseTo(0.2);
    expect(nearestFraction(route, { x: -50, y: -50 })).toBe(0);
  });

  it('round-trips with pointAlong', () => {
    for (const t of [0.1, 0.35, 0.8]) {
      expect(nearestFraction(route, pointAlong(route, t))).toBeCloseTo(t);
    }
  });
});

describe('floating-point noise', () => {
  it('a near-level segment stays level when rounded or shortened', () => {
    // React Flow can report 359.99995 for 360 when zoomed in.
    const d = roundedPath([
      { x: 0, y: 360 },
      { x: 40, y: 360 },
      { x: 40, y: 359.99995 },
      { x: 100, y: 359.99995 },
    ]);
    // Every coordinate pair stays within a hair of y = 360: nothing is pushed sideways by the radius.
    const ys = d.replace(/[MLQ]/g, ' ').trim().split(/[\s,]+/).map(Number).filter((_, i) => i % 2 === 1);
    for (const y of ys) expect(Math.abs(y - 360)).toBeLessThan(0.01);
  });
});
