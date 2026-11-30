import type { Axis } from './axis';
import type { GuideLine } from './guides';
import { pointAlong } from './routing';
import { snapRect, type SnapResult } from './snap';
import type { Point } from './types';

/** How far a guide runs past the label and line it connects. */
const GUIDE_OVERHANG = 8;

interface Segment {
  a: Point;
  b: Point;
  horizontal: boolean;
}

/** The straight section of the route nearest to `p` (ignoring zero-length ones). */
export function nearestSegment(route: Point[], p: Point): Segment | null {
  let best: { segment: Segment; distance: number } | null = null;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    if (len2 < 1) continue;
    const f = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
    const distance = Math.hypot(a.x + (b.x - a.x) * f - p.x, a.y + (b.y - a.y) * f - p.y);
    if (!best || distance < best.distance) {
      best = { segment: { a, b, horizontal: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) }, distance };
    }
  }
  return best?.segment ?? null;
}

/**
 * Snapping for a dragged arrow label, with guides showing what it snapped to:
 * - onto its line (centred across it);
 * - to the middle of the line: the midpoint of the straight section it's beside,
 *   or the halfway point of the whole arrow when that falls on the same section;
 * - then, on any axis still free, into line with shapes and other labels.
 */
export function snapLabel(
  centre: Point,
  size: { width: number; height: number },
  route: Point[],
  others: { x: number; y: number; width: number; height: number }[],
  threshold: number,
): SnapResult {
  const segment = nearestSegment(route, centre);
  let dx = 0;
  let dy = 0;
  const free: Axis[] = ['x', 'y'];
  const lineGuides: GuideLine[] = [];

  if (segment) {
    const { a, b, horizontal } = segment;
    // In this frame, "along" runs with the line and "across" perpendicular to it.
    const along: Axis = horizontal ? 'x' : 'y';
    const across: Axis = horizontal ? 'y' : 'x';
    const lineAt = a[across];
    const lo = Math.min(a[along], b[along]);
    const hi = Math.max(a[along], b[along]);
    const halfAlong = (horizontal ? size.width : size.height) / 2;
    const halfAcross = (horizontal ? size.height : size.width) / 2;

    // Centred on the line.
    let c = centre[across];
    if (Math.abs(c - lineAt) <= threshold) {
      c = lineAt;
      if (horizontal) dy = lineAt - centre.y;
      else dx = lineAt - centre.x;
      free.splice(free.indexOf(across), 1);
      lineGuides.push({
        orientation: horizontal ? 'horizontal' : 'vertical',
        pos: lineAt,
        from: Math.min(lo, centre[along] - halfAlong) - GUIDE_OVERHANG,
        to: Math.max(hi, centre[along] + halfAlong) + GUIDE_OVERHANG,
      });
    }

    // The middle of the line.
    const middles = [(lo + hi) / 2];
    const half = pointAlong(route, 0.5);
    if (Math.abs(half[across] - lineAt) < 0.5 && half[along] >= lo && half[along] <= hi) middles.push(half[along]);
    let best: number | null = null;
    for (const m of middles) {
      if (Math.abs(m - centre[along]) <= threshold && (best === null || Math.abs(m - centre[along]) < Math.abs(best - centre[along]))) {
        best = m;
      }
    }
    if (best !== null) {
      if (horizontal) dx = best - centre.x;
      else dy = best - centre.y;
      free.splice(free.indexOf(along), 1);
      lineGuides.push({
        orientation: horizontal ? 'vertical' : 'horizontal',
        pos: best,
        from: Math.min(lineAt, c - halfAcross) - GUIDE_OVERHANG,
        to: Math.max(lineAt, c + halfAcross) + GUIDE_OVERHANG,
      });
    }
  }

  const rect = { x: centre.x + dx - size.width / 2, y: centre.y + dy - size.height / 2, ...size };
  const snap = snapRect(rect, others, threshold, free);
  return { ...snap, dx: dx + snap.dx, dy: dy + snap.dy, guides: [...lineGuides, ...snap.guides] };
}
