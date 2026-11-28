import { bottom, centerX, centerY, rectsOverlap, right, type Rect, type Side } from './types';

export const QUICK_CREATE_GAP = 80;
const CLEARANCE = 16;
const MAX_ATTEMPTS = 24;

/**
 * Where to put a new box created from `source` in direction `side`: one
 * standard gap away, centred on the source. If that spot is taken, fan out
 * sideways (alternating either side) until a free spot is found.
 */
export function quickCreatePosition(
  source: Rect,
  side: Side,
  size: { width: number; height: number },
  others: Rect[],
  gap = QUICK_CREATE_GAP,
): { x: number; y: number } {
  const base = {
    top: { x: centerX(source) - size.width / 2, y: source.y - gap - size.height },
    bottom: { x: centerX(source) - size.width / 2, y: bottom(source) + gap },
    left: { x: source.x - gap - size.width, y: centerY(source) - size.height / 2 },
    right: { x: right(source) + gap, y: centerY(source) - size.height / 2 },
  }[side];

  const horizontal = side === 'left' || side === 'right';
  const step = (horizontal ? size.height : size.width) + gap / 2;

  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    // 0, +1, -1, +2, -2, ...
    const n = i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 === 1 ? 1 : -1);
    const candidate = horizontal ? { x: base.x, y: base.y + n * step } : { x: base.x + n * step, y: base.y };
    if (!others.some((o) => rectsOverlap({ ...candidate, ...size }, o, CLEARANCE))) return candidate;
  }
  return base;
}
