import { project, type Axis } from './axis';
import type { Rect } from './types';

/**
 * A line drawn when edges or centres line up. `pos` is the shared coordinate;
 * `from`/`to` is the extent along the other axis.
 * Vertical lines come from x-alignment, horizontal lines from y-alignment.
 */
export interface GuideLine {
  orientation: 'vertical' | 'horizontal';
  pos: number;
  from: number;
  to: number;
}

function keyValues(r: Rect, axis: Axis): number[] {
  const { s, e } = project(r, axis);
  return [s, (s + e) / 2, e];
}

/** Every offset that would line one of the moving rect's edges/centre up with another rect's. */
export function alignmentOffsets(moving: Rect, others: Rect[], axis: Axis): number[] {
  const mine = keyValues(moving, axis);
  const offsets: number[] = [];
  for (const other of others) {
    for (const theirs of keyValues(other, axis)) {
      for (const m of mine) offsets.push(theirs - m);
    }
  }
  return offsets;
}

/** Guide lines for every alignment that currently holds, merged per coordinate. */
export function alignmentGuides(moving: Rect, others: Rect[], tolerance = 0.5): GuideLine[] {
  const lines: GuideLine[] = [];
  for (const axis of ['x', 'y'] as const) {
    const orientation = axis === 'x' ? 'vertical' : 'horizontal';
    const mine = keyValues(moving, axis);
    const m = project(moving, axis);
    const byPos = new Map<number, GuideLine>();
    for (const other of others) {
      const o = project(other, axis);
      for (const theirs of keyValues(other, axis)) {
        const hit = mine.find((v) => Math.abs(v - theirs) <= tolerance);
        if (hit === undefined) continue;
        const pos = Math.round(hit * 100) / 100;
        const from = Math.min(m.cs, o.cs);
        const to = Math.max(m.ce, o.ce);
        const existing = byPos.get(pos);
        if (existing) {
          existing.from = Math.min(existing.from, from);
          existing.to = Math.max(existing.to, to);
        } else {
          byPos.set(pos, { orientation, pos, from, to });
        }
      }
    }
    lines.push(...byPos.values());
  }
  return lines;
}
