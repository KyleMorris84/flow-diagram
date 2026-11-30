import { shift, type Axis } from './axis';
import { alignmentGuides, alignmentOffsets, type GuideLine } from './guides';
import { spacingMarkers, spacingOffsets, type SpacingMarker } from './spacing';
import type { Rect } from './types';

export interface SnapResult {
  dx: number;
  dy: number;
  guides: GuideLine[];
  spacings: SpacingMarker[];
}

function nearest(offsets: number[], threshold: number): number {
  let best = 0;
  let bestAbs = Infinity;
  for (const o of offsets) {
    const abs = Math.abs(o);
    if (abs <= threshold && abs < bestAbs) {
      best = o;
      bestAbs = abs;
    }
  }
  return best;
}

/**
 * Snaps a moving rect to the closest alignment or equal-spacing position on
 * each axis (within `threshold`) and returns the guides that hold afterwards.
 * `axes` limits which axes may snap (the others stay where they are).
 */
export function snapRect(moving: Rect, others: Rect[], threshold: number, axes: Axis[] = ['x', 'y']): SnapResult {
  let rect = moving;
  const delta = { x: 0, y: 0 };
  for (const axis of axes) {
    const offsets = [...alignmentOffsets(rect, others, axis), ...spacingOffsets(rect, others, axis)];
    delta[axis] = nearest(offsets, threshold);
    rect = shift(rect, axis, delta[axis]);
  }
  return {
    dx: delta.x,
    dy: delta.y,
    guides: alignmentGuides(rect, others),
    spacings: [...spacingMarkers(rect, others, 'x'), ...spacingMarkers(rect, others, 'y')],
  };
}
