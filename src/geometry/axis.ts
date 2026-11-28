import type { Rect } from './types';

export type Axis = 'x' | 'y';

/** A rect projected onto one axis: main-axis start/end plus cross-axis start/end. */
export interface Span {
  s: number;
  e: number;
  cs: number;
  ce: number;
}

export function project(r: Rect, axis: Axis): Span {
  return axis === 'x'
    ? { s: r.x, e: r.x + r.width, cs: r.y, ce: r.y + r.height }
    : { s: r.y, e: r.y + r.height, cs: r.x, ce: r.x + r.width };
}

export function shift(r: Rect, axis: Axis, delta: number): Rect {
  return axis === 'x' ? { ...r, x: r.x + delta } : { ...r, y: r.y + delta };
}
