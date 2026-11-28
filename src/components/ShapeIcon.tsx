import { shapeOutline, type ShapeType } from '../geometry/shapes';

/** Icon-sized size for each shape, inside a 20×20 box. */
const ICON_SIZE: Partial<Record<ShapeType, [number, number]>> = {
  circle: [13, 13],
  decision: [16, 13],
  database: [13, 15],
  note: [14, 14],
  ellipse: [17, 11],
};

/** A small drawing of a shape, built from the same outline as the real node. */
export default function ShapeIcon({ shape }: { shape: ShapeType }) {
  if (shape === 'text') {
    return (
      <svg viewBox="0 0 20 20" className="shape-icon" aria-hidden="true">
        <path d="M5 5h10M10 5v11" />
      </svg>
    );
  }
  const [w, h] = ICON_SIZE[shape] ?? [16, 11];
  const outline = shapeOutline(shape, w, h)!;
  return (
    <svg viewBox="0 0 20 20" className={`shape-icon shape-icon-${shape}`} aria-hidden="true">
      <g transform={`translate(${(20 - w) / 2} ${(20 - h) / 2})`}>
        <path d={outline.body} />
        {outline.detail && <path d={outline.detail} />}
      </g>
    </svg>
  );
}
