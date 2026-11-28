import { ViewportPortal, useStore } from '@xyflow/react';
import { useDiagram } from '../store/diagramStore';

const TICK = 4;

/** Draws alignment lines and equal-spacing markers while dragging, in canvas coordinates. */
export default function AlignmentGuides() {
  const guides = useDiagram((s) => s.guides);
  const spacings = useDiagram((s) => s.spacings);
  const zoom = useStore((s) => s.transform[2]);
  if (guides.length === 0 && spacings.length === 0) return null;

  // Keep lines and labels the same size on screen regardless of zoom.
  const stroke = 1 / zoom;
  const tick = TICK / zoom;

  return (
    <ViewportPortal>
      <svg className="guides" style={{ overflow: 'visible', position: 'absolute', left: 0, top: 0 }}>
        {guides.map((g, i) =>
          g.orientation === 'vertical' ? (
            <line key={`g${i}`} className="guide-line" x1={g.pos} x2={g.pos} y1={g.from} y2={g.to} strokeWidth={stroke} />
          ) : (
            <line key={`g${i}`} className="guide-line" y1={g.pos} y2={g.pos} x1={g.from} x2={g.to} strokeWidth={stroke} />
          ),
        )}
        {spacings.map((s, i) => {
          const length = Math.round(s.to - s.from);
          const mid = (s.from + s.to) / 2;
          const horizontal = s.orientation === 'horizontal';
          return (
            <g key={`s${i}`} className="spacing-marker" strokeWidth={stroke}>
              {horizontal ? (
                <>
                  <line x1={s.from} x2={s.to} y1={s.at} y2={s.at} />
                  <line x1={s.from} x2={s.from} y1={s.at - tick} y2={s.at + tick} />
                  <line x1={s.to} x2={s.to} y1={s.at - tick} y2={s.at + tick} />
                </>
              ) : (
                <>
                  <line y1={s.from} y2={s.to} x1={s.at} x2={s.at} />
                  <line y1={s.from} y2={s.from} x1={s.at - tick} x2={s.at + tick} />
                  <line y1={s.to} y2={s.to} x1={s.at - tick} x2={s.at + tick} />
                </>
              )}
              <g transform={horizontal ? `translate(${mid} ${s.at}) scale(${1 / zoom})` : `translate(${s.at} ${mid}) scale(${1 / zoom})`}>
                <rect className="spacing-label-bg" x={-16} y={-9} width={32} height={18} rx={9} />
                <text className="spacing-label" textAnchor="middle" dominantBaseline="central">
                  {length}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </ViewportPortal>
  );
}
