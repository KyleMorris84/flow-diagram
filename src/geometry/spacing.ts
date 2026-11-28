import { project, type Axis, type Span } from './axis';
import type { Rect } from './types';

/**
 * A measured gap between two rects. Horizontal markers span x from `from` to
 * `to`, drawn at y = `at`. Vertical markers span y, drawn at x = `at`.
 */
export interface SpacingMarker {
  orientation: 'horizontal' | 'vertical';
  from: number;
  to: number;
  at: number;
}

const crossOverlaps = (a: Span, b: Span) => a.cs < b.ce && a.ce > b.cs;

/** Others sharing the moving rect's row (axis x) or column (axis y), sorted along the axis. */
function lane(moving: Rect, others: Rect[], axis: Axis): Span[] {
  const m = project(moving, axis);
  return others
    .map((o) => project(o, axis))
    .filter((o) => crossOverlaps(o, m))
    .sort((a, b) => a.s - b.s);
}

/** Neighbouring pairs in the lane with a positive gap between them. */
function gapsIn(spans: Span[]): { a: Span; b: Span; gap: number }[] {
  const result: { a: Span; b: Span; gap: number }[] = [];
  for (let i = 0; i < spans.length - 1; i++) {
    const a = spans[i];
    const b = spans[i + 1];
    if (b.s > a.e) result.push({ a, b, gap: b.s - a.e });
  }
  return result;
}

/** True if no lane span sits within the interval (lo, hi) on the main axis. */
function clearBetween(spans: Span[], lo: number, hi: number, tolerance: number): boolean {
  return !spans.some((o) => o.s < hi - tolerance && o.e > lo + tolerance);
}

/**
 * Offsets that would make the moving rect equally spaced with its neighbours:
 * either centred between two rects, or continuing an existing gap in the lane.
 */
export function spacingOffsets(moving: Rect, others: Rect[], axis: Axis): number[] {
  const m = project(moving, axis);
  const size = m.e - m.s;
  const spans = lane(moving, others, axis);
  const gaps = gapsIn(spans);
  const offsets: number[] = [];

  // Centred between two neighbours.
  for (const { a, b, gap } of gaps) {
    if (gap >= size) offsets.push((a.e + b.s - size) / 2 - m.s);
  }

  // Continue an existing gap after/before any rect in the lane.
  for (const { gap } of gaps) {
    for (const r of spans) {
      const after = r.e + gap;
      if (clearBetween(spans, r.e, after + size, 0.5)) offsets.push(after - m.s);
      const before = r.s - gap - size;
      if (clearBetween(spans, before, r.s, 0.5)) offsets.push(before - m.s);
    }
  }
  return offsets;
}

function marker(a: Span, b: Span, axis: Axis): SpacingMarker {
  const lo = Math.max(a.cs, b.cs);
  const hi = Math.min(a.ce, b.ce);
  const at = lo <= hi ? (lo + hi) / 2 : (Math.min(a.cs, b.cs) + Math.max(a.ce, b.ce)) / 2;
  return { orientation: axis === 'x' ? 'horizontal' : 'vertical', from: a.e, to: b.s, at };
}

/** Markers for every equal-gap relationship the moving rect currently takes part in. */
export function spacingMarkers(moving: Rect, others: Rect[], axis: Axis, tolerance = 0.5): SpacingMarker[] {
  const m = project(moving, axis);
  const spans = lane(moving, others, axis);
  const before = spans.filter((o) => o.e <= m.s + tolerance).sort((a, b) => b.e - a.e)[0];
  const after = spans.filter((o) => o.s >= m.e - tolerance).sort((a, b) => a.s - b.s)[0];
  const gapBefore = before ? m.s - before.e : 0;
  const gapAfter = after ? after.s - m.e : 0;
  const same = (a: number, b: number) => Math.abs(a - b) <= tolerance;

  const markers: SpacingMarker[] = [];

  // Centred between two neighbours.
  if (before && after && gapBefore > tolerance && same(gapBefore, gapAfter)) {
    markers.push(marker(before, m, axis), marker(m, after, axis));
  }

  // Matches a gap that already exists elsewhere in the lane.
  const gaps = gapsIn(spans);
  if (before && gapBefore > tolerance) {
    const matches = gaps.filter((g) => same(g.gap, gapBefore));
    if (matches.length) markers.push(marker(before, m, axis), ...matches.map((g) => marker(g.a, g.b, axis)));
  }
  if (after && gapAfter > tolerance) {
    const matches = gaps.filter((g) => same(g.gap, gapAfter));
    if (matches.length) markers.push(marker(m, after, axis), ...matches.map((g) => marker(g.a, g.b, axis)));
  }

  const seen = new Set<string>();
  return markers.filter((mk) => {
    const key = `${mk.orientation}:${mk.from.toFixed(1)}:${mk.to.toFixed(1)}:${mk.at.toFixed(1)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
