import { DOCUMENT_WAVE, IO_SKEW, NOTE_FOLD, type ShapeType } from './shapes';
import type { Point, Side } from './types';

/**
 * Connection points ("ports"): several per side, more on bigger shapes. A port
 * is a side plus an offset along it (0 = top/left end, 1 = bottom/right end,
 * 0.5 = the middle), so pinned arrows keep their place proportionally when a
 * shape is resized.
 */
export interface Port {
  side: Side;
  /** Missing means the middle (0.5). */
  offset?: number;
}

/** Ports on a side are at least this far apart (and from the corners). */
export const PORT_SPACING = 30;

const OFFSET_PRECISION = 1e4;

/** Rounds an offset so it round-trips through handle ids; the middle becomes undefined. */
export function normalizeOffset(offset: number | undefined): number | undefined {
  if (offset === undefined) return undefined;
  const r = Math.round(Math.min(1, Math.max(0, offset)) * OFFSET_PRECISION) / OFFSET_PRECISION;
  return r === 0.5 ? undefined : r;
}

/**
 * How much of each side (around its middle) has ports. Diamonds and ellipses
 * curve away from their bounding box, so near the corners one side's ports
 * would land on top of the neighbouring side's: keep each side to its own
 * stretch of outline (a diamond's half edges; an ellipse's ±45° arc).
 */
function portSpan(shape: ShapeType): number {
  switch (shape) {
    case 'decision':
      return 0.5;
    case 'ellipse':
    case 'circle':
      return 0.7;
    default:
      return 1;
  }
}

/**
 * Offsets of the ports along one side. Always an odd number, so there is a
 * port in the middle, and as many as fit at least PORT_SPACING apart.
 */
export function portOffsets(shape: ShapeType, length: number): number[] {
  const span = portSpan(shape);
  let n = Math.max(1, Math.floor((length * span) / PORT_SPACING) - 1);
  if (n % 2 === 0) n -= 1;
  return Array.from({ length: n }, (_, i) => normalizeOffset(0.5 + span * ((i + 1) / (n + 1) - 0.5)) ?? 0.5);
}

function roundedCornerDepth(along: number, length: number, r: number): number {
  const d = along < r ? r - along : along > length - r ? along - (length - r) : 0;
  return d > 0 ? r - Math.sqrt(Math.max(0, r * r - d * d)) : 0;
}

/**
 * How far inside the bounding box the shape's outline is at `offset` along a
 * side, measured in from that side.
 */
export function outlineDepth(shape: ShapeType, w: number, h: number, side: Side, offset = 0.5): number {
  const horizontal = side === 'top' || side === 'bottom';
  const length = horizontal ? w : h;
  const along = offset * length;
  const u = 2 * offset - 1; // -1..1 across the side
  switch (shape) {
    case 'ellipse':
    case 'circle': {
      const half = horizontal ? h / 2 : w / 2;
      return half * (1 - Math.sqrt(Math.max(0, 1 - u * u)));
    }
    case 'decision':
      return (horizontal ? h / 2 : w / 2) * Math.abs(u);
    case 'process':
      return roundedCornerDepth(along, length, Math.min(10, h / 5, w / 2, h / 2));
    case 'terminator':
      return roundedCornerDepth(along, length, Math.min(h / 2, w / 2));
    case 'io': {
      const s = Math.min(IO_SKEW, w / 4);
      switch (side) {
        case 'left':
          return s * (1 - offset);
        case 'right':
          return s * offset;
        case 'top':
          return along < s ? h * (1 - along / s) : 0;
        case 'bottom':
          return along > w - s ? (h * (along - (w - s))) / s : 0;
      }
      return 0;
    }
    case 'database': {
      const ry = Math.min(8, h / 6);
      return horizontal ? ry * (1 - Math.sqrt(Math.max(0, 1 - u * u))) : 0;
    }
    case 'document': {
      if (side !== 'bottom') return 0;
      const a = Math.min(DOCUMENT_WAVE, h / 8);
      // Two quadratic curves: a crest on the right half, a trough on the left half.
      const p = along >= w / 2 ? (w - along) / (w / 2) : (w / 2 - along) / (w / 2);
      return along >= w / 2 ? a + 4 * a * p * (1 - p) : a - 4 * a * p * (1 - p);
    }
    case 'note': {
      const f = Math.min(NOTE_FOLD, w / 4, h / 4);
      if (side === 'top') return Math.max(0, along - (w - f));
      if (side === 'right') return Math.max(0, f - along);
      return 0;
    }
    case 'text':
      return 0;
  }
}

/** A port's position on the shape's outline, relative to its top-left corner. */
export function portPoint(shape: ShapeType, w: number, h: number, side: Side, offset = 0.5): Point {
  const d = outlineDepth(shape, w, h, side, offset);
  switch (side) {
    case 'top':
      return { x: offset * w, y: d };
    case 'bottom':
      return { x: offset * w, y: h - d };
    case 'left':
      return { x: d, y: offset * h };
    case 'right':
      return { x: w - d, y: offset * h };
  }
}

export type HandleKind = 's' | 't';

/** React Flow handle id for a port: `s-top` for the middle, `s-top@0.25` elsewhere. */
export function handleId(kind: HandleKind, side: Side, offset?: number): string {
  const o = normalizeOffset(offset);
  return o === undefined ? `${kind}-${side}` : `${kind}-${side}@${o}`;
}

const HANDLE_ID = /^([st])-(top|right|bottom|left)(?:@([0-9.]+))?$/;

export function parseHandleId(id: string | null | undefined): (Port & { kind: HandleKind }) | null {
  const m = id ? HANDLE_ID.exec(id) : null;
  if (!m) return null;
  return { kind: m[1] as HandleKind, side: m[2] as Side, offset: normalizeOffset(m[3] ? Number(m[3]) : undefined) };
}
