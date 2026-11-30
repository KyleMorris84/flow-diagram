import type { Point, Rect, Side } from './types';

/** One end of an arrow: where it touches the shape, which side it leaves from, and the shape's box. */
export interface RouteEnd {
  point: Point;
  side: Side;
  rect: Rect;
}

export interface Route {
  /** Polyline from the source point to the target point, corners only. */
  points: Point[];
  /** Length plus a penalty per bend: lower is a nicer route. */
  cost: number;
}

/** How far arrows keep away from the shapes they connect. */
export const ROUTE_MARGIN = 20;
const BEND_COST = 40;
/** Small pull towards the middle so elbows sit centred between shapes, not hugging one. */
const CENTRE_PULL = 0.05;

type Dir = 0 | 1 | 2 | 3; // up, right, down, left
const SIDE_DIR: Record<Side, Dir> = { top: 0, right: 1, bottom: 2, left: 3 };
const opposite = (d: Dir) => ((d + 2) % 4) as Dir;

function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 };
}

/** True if the open segment a→b passes through the interior of r. */
function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > r.x && minX < r.x + r.width && maxY > r.y && minY < r.y + r.height;
}

const inside = (p: Point, r: Rect) => p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

/** The point just clear of a shape's side, straight out from where the arrow touches it. */
function stub(end: RouteEnd, margin: number): Point {
  const { rect, side, point } = end;
  switch (side) {
    case 'top':
      return { x: point.x, y: rect.y - margin };
    case 'bottom':
      return { x: point.x, y: rect.y + rect.height + margin };
    case 'left':
      return { x: rect.x - margin, y: point.y };
    case 'right':
      return { x: rect.x + rect.width + margin, y: point.y };
  }
}

/** Removes points that sit in the middle of a straight run. */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.x - p.x) < 0.01 && Math.abs(prev.y - p.y) < 0.01) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const collinear = (Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - p.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - p.y) < 0.01);
      if (collinear) out.pop();
    }
    out.push(p);
  }
  return out;
}

/**
 * Shortest orthogonal path between two stubs that avoids both shapes, using a
 * sparse grid of "interesting" lines (shape edges plus margin, stubs, and the
 * gaps between shapes). Returns null if the shapes are too close for `margin`.
 */
function search(source: RouteEnd, target: RouteEnd, margin: number): Route | null {
  const s1 = stub(source, margin);
  const t1 = stub(target, margin);
  // Obstacles are a hair smaller than the margin so lines running exactly at the margin are allowed.
  const obstacles = [inflate(source.rect, margin - 0.5), inflate(target.rect, margin - 0.5)];
  if (obstacles.some((o) => inside(s1, o) || inside(t1, o))) return null;

  const sr = inflate(source.rect, margin);
  const tr = inflate(target.rect, margin);
  const xEdges = [sr.x, sr.x + sr.width, tr.x, tr.x + tr.width];
  const yEdges = [sr.y, sr.y + sr.height, tr.y, tr.y + tr.height];
  const xs = new Set([s1.x, t1.x, ...xEdges]);
  const ys = new Set([s1.y, t1.y, ...yEdges]);
  for (const a of [source.rect.x, source.rect.x + source.rect.width])
    for (const b of [target.rect.x, target.rect.x + target.rect.width]) xs.add((a + b) / 2);
  for (const a of [source.rect.y, source.rect.y + source.rect.height])
    for (const b of [target.rect.y, target.rect.y + target.rect.height]) ys.add((a + b) / 2);
  xs.add((s1.x + t1.x) / 2);
  ys.add((s1.y + t1.y) / 2);

  const xList = [...xs].sort((a, b) => a - b);
  const yList = [...ys].sort((a, b) => a - b);
  const grid = buildGrid(xList, yList, obstacles);

  const centre = { x: (s1.x + t1.x) / 2, y: (s1.y + t1.y) / 2 };
  const bendCost = (p: number) =>
    BEND_COST + CENTRE_PULL * (Math.abs(grid.x(p) - centre.x) + Math.abs(grid.y(p) - centre.y));
  const startDir = SIDE_DIR[source.side];
  const arriveDir = opposite(SIDE_DIR[target.side]); // the last leg points into the target
  const start = grid.index(xList.indexOf(s1.x), yList.indexOf(s1.y));
  const goal = grid.index(xList.indexOf(t1.x), yList.indexOf(t1.y));

  // Dijkstra over (point, heading). `done` states have paid for the final turn into the
  // target; the first one popped is the best route. Ties go to the earliest-queued state.
  type State = { point: number; dir: Dir; cost: number; prev: State | null; done: boolean };
  const best = new Float64Array(grid.size * 4).fill(Infinity);
  const open = new MinQueue<State>();
  open.push({ point: start, dir: startDir, cost: 0, prev: null, done: false }, 0);
  for (let cur = open.pop(); cur; cur = open.pop()) {
    if (cur.done) {
      const path: Point[] = [];
      for (let s: State | null = cur.prev; s; s = s.prev) path.unshift({ x: grid.x(s.point), y: grid.y(s.point) });
      return { points: simplify([source.point, ...path, target.point]), cost: cur.cost + margin * 2 };
    }
    if (best[cur.point * 4 + cur.dir] < cur.cost) continue;

    if (cur.point === goal && cur.dir !== opposite(arriveDir)) {
      const cost = cur.cost + (cur.dir === arriveDir ? 0 : bendCost(goal));
      open.push({ point: goal, dir: arriveDir, cost, prev: cur, done: true }, cost);
    }

    for (const dir of NEIGHBOUR_ORDER) {
      if (dir === opposite(cur.dir)) continue; // no U-turns on the spot
      const next = grid.neighbour[cur.point * 4 + dir];
      if (next < 0) continue;
      const cost = cur.cost + grid.distance(cur.point, next) + (dir === cur.dir ? 0 : bendCost(cur.point));
      if (cost < best[next * 4 + dir]) {
        best[next * 4 + dir] = cost;
        open.push({ point: next, dir, cost, prev: cur, done: false }, cost);
      }
    }
  }
  return null;
}

/** The order neighbours are tried in, which decides between equally good routes. */
const NEIGHBOUR_ORDER: Dir[] = [3, 1, 0, 2];

/**
 * The routing grid: points where the x and y lines cross, minus those inside
 * an obstacle. Each point links to the next free point in each direction,
 * unless an obstacle lies between them. Points are numbered `xi * ny + yi`.
 */
function buildGrid(xList: number[], yList: number[], obstacles: Rect[]) {
  const nx = xList.length;
  const ny = yList.length;
  const size = nx * ny;
  const index = (xi: number, yi: number) => xi * ny + yi;
  const x = (p: number) => xList[Math.floor(p / ny)];
  const y = (p: number) => yList[p % ny];
  const free = new Uint8Array(size);
  for (let p = 0; p < size; p++) free[p] = obstacles.some((o) => inside({ x: x(p), y: y(p) }, o)) ? 0 : 1;

  // neighbour[p * 4 + dir]: the linked point in that direction, or -1.
  const neighbour = new Int32Array(size * 4).fill(-1);
  const link = (a: number, b: number, dir: Dir) => {
    if (obstacles.some((o) => segmentHitsRect({ x: x(a), y: y(a) }, { x: x(b), y: y(b) }, o))) return;
    neighbour[a * 4 + dir] = b;
    neighbour[b * 4 + opposite(dir)] = a;
  };
  const linkLine = (points: number[], dir: Dir) => {
    const open = points.filter((p) => free[p]);
    for (let i = 0; i < open.length - 1; i++) link(open[i], open[i + 1], dir);
  };
  for (let yi = 0; yi < ny; yi++) linkLine(xList.map((_, xi) => index(xi, yi)), 1);
  for (let xi = 0; xi < nx; xi++) linkLine(yList.map((_, yi) => index(xi, yi)), 2);

  const distance = (a: number, b: number) => Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b));
  return { size, index, x, y, neighbour, distance };
}

/** A binary-heap priority queue; equal priorities come out in the order they went in. */
class MinQueue<T> {
  private items: { value: T; priority: number; seq: number }[] = [];
  private seq = 0;

  push(value: T, priority: number) {
    const items = this.items;
    items.push({ value, priority, seq: this.seq++ });
    for (let i = items.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (!this.before(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop(): T | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && this.before(items[l], items[m])) m = l;
        if (r < items.length && this.before(items[r], items[m])) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m], items[i]];
        i = m;
      }
    }
    return top.value;
  }

  private before(a: { priority: number; seq: number }, b: { priority: number; seq: number }) {
    return a.priority < b.priority || (a.priority === b.priority && a.seq < b.seq);
  }
}

/** Last resort when shapes overlap: a simple elbow that ignores the shapes. */
function fallback(source: RouteEnd, target: RouteEnd): Route {
  const s1 = stub(source, 8);
  const t1 = stub(target, 8);
  const horizontal = source.side === 'left' || source.side === 'right';
  const mid = horizontal ? { x: (s1.x + t1.x) / 2, y: s1.y } : { x: s1.x, y: (s1.y + t1.y) / 2 };
  const mid2 = horizontal ? { x: mid.x, y: t1.y } : { x: t1.x, y: mid.y };
  const points = simplify([source.point, s1, mid, mid2, t1, target.point]);
  return { points, cost: Infinity };
}

/**
 * Routes an arrow between two shapes with right-angled segments. It leaves and
 * arrives straight out of the chosen sides and goes around both shapes, so
 * arrows never cut through or hide behind the boxes they connect.
 */
export function routeOrthogonal(source: RouteEnd, target: RouteEnd): Route {
  // Shapes very close together can't fit a full margin; try tighter clearances.
  for (const margin of [ROUTE_MARGIN, ROUTE_MARGIN / 2, 4]) {
    const route = search(source, target, margin);
    if (route) return route;
  }
  return fallback(source, target);
}

/** A point on a shape's side (`offset` 0–1 along it; the middle by default): where an arrow on that side touches it. */
export function sidePoint(rect: Rect, side: Side, offset = 0.5): Point {
  switch (side) {
    case 'top':
      return { x: rect.x + rect.width * offset, y: rect.y };
    case 'bottom':
      return { x: rect.x + rect.width * offset, y: rect.y + rect.height };
    case 'left':
      return { x: rect.x, y: rect.y + rect.height * offset };
    case 'right':
      return { x: rect.x + rect.width, y: rect.y + rect.height * offset };
  }
}

/**
 * Unit direction of the segment a→b along its dominant axis. Segments are meant
 * to be horizontal or vertical, but coordinates can carry tiny floating-point
 * noise (e.g. 359.99995 vs 360 after zooming); taking the sign of both axes
 * would then nudge points sideways and tilt the line.
 */
export function axisDirection(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
}

/** SVG path for a polyline with rounded corners. */
export function roundedPath(points: Point[], radius = 10): string {
  if (points.length === 0) return '';
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const lenIn = Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
    const lenOut = Math.abs(next.x - cur.x) + Math.abs(next.y - cur.y);
    const r = Math.min(radius, lenIn / 2, lenOut / 2);
    const dirIn = axisDirection(prev, cur);
    const dirOut = axisDirection(cur, next);
    d += ` L${cur.x - dirIn.x * r},${cur.y - dirIn.y * r} Q${cur.x},${cur.y} ${cur.x + dirOut.x * r},${cur.y + dirOut.y * r}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last.x},${last.y}`;
}

export interface PointOnRoute extends Point {
  /** Direction of the segment the point is on. */
  orientation: 'horizontal' | 'vertical';
}

const segmentLength = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Segments shorter than this (small jogs) take their direction from a neighbour, so labels don't flip on them. */
const MIN_ORIENTATION_SEGMENT = 30;

function orientationAt(points: Point[], i: number): PointOnRoute['orientation'] {
  const own = (j: number) => (Math.abs(points[j].y - points[j + 1].y) < 0.01 ? 'horizontal' : 'vertical');
  if (segmentLength(points[i], points[i + 1]) >= MIN_ORIENTATION_SEGMENT) return own(i);
  const before = i > 0 ? segmentLength(points[i - 1], points[i]) : -1;
  const after = i < points.length - 2 ? segmentLength(points[i + 1], points[i + 2]) : -1;
  if (before < 0 && after < 0) return own(i);
  return before >= after ? own(i - 1) : own(i + 1);
}

/**
 * The point a fraction `t` (0–1) of the way along a route, measured by length.
 * Labels hang off this, so as shapes move they slide smoothly along the line
 * and keep their proportional place on it, instead of hopping between segments.
 */
export function pointAlong(points: Point[], t: number): PointOnRoute {
  if (points.length === 0) return { x: 0, y: 0, orientation: 'horizontal' };
  const total = points.slice(1).reduce((sum, p, i) => sum + segmentLength(points[i], p), 0);
  let remaining = Math.min(1, Math.max(0, t)) * total;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = segmentLength(a, b);
    if (remaining <= len || i === points.length - 2) {
      const f = len === 0 ? 0 : Math.min(1, remaining / len);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, orientation: orientationAt(points, i) };
    }
    remaining -= len;
  }
  return { ...points[0], orientation: 'horizontal' };
}

/** The fraction (0–1) along a route of the route's point nearest to `p`. */
export function nearestFraction(points: Point[], p: Point): number {
  let total = 0;
  let best = { distance: Infinity, at: 0 };
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = segmentLength(a, b);
    const f = len === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len)));
    const distance = Math.hypot(a.x + (b.x - a.x) * f - p.x, a.y + (b.y - a.y) * f - p.y);
    if (distance < best.distance) best = { distance, at: total + f * len };
    total += len;
  }
  return total === 0 ? 0.5 : best.at / total;
}
