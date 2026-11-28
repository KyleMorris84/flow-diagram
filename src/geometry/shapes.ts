import type { Side } from './types';

export type ShapeType =
  | 'process'
  | 'terminator'
  | 'decision'
  | 'io'
  | 'ellipse'
  | 'circle'
  | 'database'
  | 'document'
  | 'note'
  | 'text';

interface ShapeSpec {
  label: string;
  minWidth: number;
  minHeight: number;
  /** Widest the text gets before wrapping, for boxes the user hasn't resized. */
  maxTextWidth: number;
  /**
   * How much bigger than the text the shape must be for the text to fit inside
   * its outline: 1 for rectangles, √2 for ellipses, 2 for diamonds.
   */
  scale: number;
  /** Fixed space around the text: top, right, bottom, left. */
  insets: [number, number, number, number];
  /** Width and height stay equal. */
  square?: boolean;
}

export const SHAPES: Record<ShapeType, ShapeSpec> = {
  process: { label: 'Process', minWidth: 120, minHeight: 48, maxTextWidth: 248, scale: 1, insets: [12, 16, 12, 16] },
  terminator: { label: 'Start / End', minWidth: 120, minHeight: 48, maxTextWidth: 232, scale: 1, insets: [12, 24, 12, 24] },
  decision: { label: 'Decision', minWidth: 120, minHeight: 80, maxTextWidth: 140, scale: 2, insets: [6, 10, 6, 10] },
  io: { label: 'Input / Output', minWidth: 130, minHeight: 48, maxTextWidth: 232, scale: 1, insets: [12, 30, 12, 30] },
  ellipse: { label: 'Ellipse', minWidth: 120, minHeight: 60, maxTextWidth: 180, scale: Math.SQRT2, insets: [6, 10, 6, 10] },
  circle: { label: 'Circle', minWidth: 64, minHeight: 64, maxTextWidth: 120, scale: Math.SQRT2, insets: [6, 6, 6, 6], square: true },
  database: { label: 'Database', minWidth: 100, minHeight: 72, maxTextWidth: 200, scale: 1, insets: [22, 16, 12, 16] },
  document: { label: 'Document', minWidth: 120, minHeight: 60, maxTextWidth: 232, scale: 1, insets: [12, 16, 18, 16] },
  note: { label: 'Sticky note', minWidth: 140, minHeight: 100, maxTextWidth: 200, scale: 1, insets: [14, 16, 14, 16] },
  text: { label: 'Text', minWidth: 40, minHeight: 28, maxTextWidth: 280, scale: 1, insets: [4, 6, 4, 6] },
};

export const SHAPE_ORDER: ShapeType[] = [
  'process',
  'terminator',
  'decision',
  'io',
  'ellipse',
  'circle',
  'database',
  'document',
  'note',
  'text',
];

const IO_SKEW = 16;
const DOCUMENT_WAVE = 6;
const NOTE_FOLD = 14;

export interface ShapeLayout {
  width: number;
  height: number;
  /** Max width for the text so it fits inside the shape. */
  textMaxWidth: number;
}

/** The max text width for a shape, given its fixed width (if the user resized it). */
export function textMaxWidth(shape: ShapeType, fixedWidth?: number): number {
  const spec = SHAPES[shape];
  if (!fixedWidth) return spec.maxTextWidth;
  const [, right, , left] = spec.insets;
  return Math.max(16, Math.floor((fixedWidth - left - right) / spec.scale));
}

/**
 * The shape's size for a measured block of text. Auto-sized shapes grow with
 * the text; resized shapes keep their width and only grow taller if needed.
 */
export function shapeLayout(
  shape: ShapeType,
  text: { width: number; height: number } | null,
  fixed: { fixedWidth?: number; minHeight?: number } = {},
): ShapeLayout {
  const spec = SHAPES[shape];
  const [top, right, bottom, left] = spec.insets;
  const tw = text?.width ?? 0;
  const th = text?.height ?? 0;
  let width = fixed.fixedWidth ?? Math.max(spec.minWidth, Math.ceil(tw * spec.scale + left + right));
  let height = Math.max(fixed.minHeight ?? spec.minHeight, Math.ceil(th * spec.scale + top + bottom));
  if (spec.square) width = height = Math.max(width, height);
  return { width, height, textMaxWidth: textMaxWidth(shape, fixed.fixedWidth) };
}

function roundedRect(w: number, h: number, r: number): string {
  r = Math.min(r, w / 2, h / 2);
  return `M${r},0 H${w - r} A${r},${r} 0 0 1 ${w},${r} V${h - r} A${r},${r} 0 0 1 ${w - r},${h} H${r} A${r},${r} 0 0 1 0,${h - r} V${r} A${r},${r} 0 0 1 ${r},0 Z`;
}

/**
 * SVG path data for a shape's outline at a given size. `detail` is an extra
 * unfilled stroke (a database lid, a note's folded corner). Text has no outline.
 */
export function shapeOutline(shape: ShapeType, w: number, h: number): { body: string; detail?: string } | null {
  switch (shape) {
    case 'process':
      // Scales down for small sizes (icons) so it never looks like a pill.
      return { body: roundedRect(w, h, Math.min(10, h / 5)) };
    case 'terminator':
      return { body: roundedRect(w, h, h / 2) };
    case 'ellipse':
    case 'circle':
      return { body: `M0,${h / 2} A${w / 2},${h / 2} 0 1 0 ${w},${h / 2} A${w / 2},${h / 2} 0 1 0 0,${h / 2} Z` };
    case 'decision':
      return { body: `M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2} Z` };
    case 'io': {
      const s = Math.min(IO_SKEW, w / 4);
      return { body: `M${s},0 H${w} L${w - s},${h} H0 Z` };
    }
    case 'database': {
      const ry = Math.min(8, h / 6);
      return {
        body: `M0,${ry} A${w / 2},${ry} 0 0 1 ${w},${ry} V${h - ry} A${w / 2},${ry} 0 0 1 0,${h - ry} Z`,
        detail: `M0,${ry} A${w / 2},${ry} 0 0 0 ${w},${ry}`,
      };
    }
    case 'document': {
      const a = Math.min(DOCUMENT_WAVE, h / 8);
      return { body: `M0,0 H${w} V${h - a} Q${(3 * w) / 4},${h - 3 * a} ${w / 2},${h - a} T0,${h - a} Z` };
    }
    case 'note': {
      const f = Math.min(NOTE_FOLD, w / 4, h / 4);
      return { body: `M0,0 H${w - f} L${w},${f} V${h} H0 Z`, detail: `M${w - f},0 V${f} H${w}` };
    }
    case 'text':
      return null;
  }
}

/**
 * How far each connection point sits inside the bounding box, for shapes
 * whose outline doesn't touch the middle of every side.
 */
export function handleInsets(shape: ShapeType, w: number, h: number): Partial<Record<Side, number>> {
  switch (shape) {
    case 'io': {
      const s = Math.min(IO_SKEW, w / 4);
      return { left: s / 2, right: s / 2 };
    }
    case 'document':
      return { bottom: Math.min(DOCUMENT_WAVE, h / 8) };
    default:
      return {};
  }
}

/** The shape a "+" button creates: the same as its source, except decisions lead to a process. */
export function quickCreateShape(source: ShapeType): ShapeType {
  return source === 'decision' ? 'process' : source;
}
