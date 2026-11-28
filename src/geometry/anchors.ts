import { bottom, centerX, centerY, right, type Rect, type Side } from './types';

/**
 * Picks which side of each box an arrow should leave from / arrive at so the
 * two ends face each other. Uses the gap between the boxes (not just their
 * centres) so boxes of very different sizes still connect sensibly.
 */
export function pickSides(source: Rect, target: Rect): { source: Side; target: Side } {
  const hGap = Math.max(target.x - right(source), source.x - right(target));
  const vGap = Math.max(target.y - bottom(source), source.y - bottom(target));

  if (hGap >= vGap) {
    return centerX(target) >= centerX(source)
      ? { source: 'right', target: 'left' }
      : { source: 'left', target: 'right' };
  }
  return centerY(target) >= centerY(source)
    ? { source: 'bottom', target: 'top' }
    : { source: 'top', target: 'bottom' };
}
