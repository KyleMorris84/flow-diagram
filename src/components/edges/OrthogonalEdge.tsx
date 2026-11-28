import { BaseEdge, getSmoothStepPath, Position, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowEdge } from '../../store/diagramStore';

/**
 * Handle sizes from app.css (`.handle` / `.handle-target`). React Flow reports a
 * handle's outer edge, which is half its size away from the shape's edge.
 */
const SOURCE_HANDLE_SIZE = 10;
const TARGET_HANDLE_SIZE = 4;
/** The line stops this far back inside the arrowhead, so its width never pokes past the tip. */
const ARROW_OVERLAP = 6;
/** The arrowhead's tip in marker units (see ArrowMarkers). */
const ARROW_TIP = 11;

/** Moves a point `d` pixels towards the shape on the given side (negative = away). */
function inward(x: number, y: number, side: Position, d: number): [number, number] {
  switch (side) {
    case Position.Top:
      return [x, y + d];
    case Position.Bottom:
      return [x, y - d];
    case Position.Left:
      return [x + d, y];
    case Position.Right:
      return [x - d, y];
  }
}

/**
 * Right-angled arrow with rounded corners. Which sides it attaches to is
 * decided in the store (see withAnchors), so this only draws the path.
 */
function OrthogonalEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
}: EdgeProps<FlowEdge>) {
  // Start exactly on the source's edge; end inside the arrowhead, whose tip sits on the target's edge.
  const [sx, sy] = inward(sourceX, sourceY, sourcePosition, SOURCE_HANDLE_SIZE / 2);
  const [tx, ty] = inward(targetX, targetY, targetPosition, TARGET_HANDLE_SIZE / 2 - ARROW_OVERLAP);
  const [path] = getSmoothStepPath({
    sourceX: sx,
    sourceY: sy,
    sourcePosition,
    targetX: tx,
    targetY: ty,
    targetPosition,
    borderRadius: 10,
    offset: 24,
  });
  return (
    <BaseEdge
      id={id}
      path={path}
      className={selected ? 'flow-edge is-selected' : 'flow-edge'}
      markerEnd={selected ? 'url(#flow-arrow-selected)' : 'url(#flow-arrow)'}
      interactionWidth={18}
    />
  );
}

/** Arrowhead definitions shared by every edge (and the connection preview). */
export function ArrowMarkers() {
  return (
    <svg className="arrow-markers" aria-hidden="true">
      <defs>
        {(['flow-arrow', 'flow-arrow-selected'] as const).map((markerId) => (
          <marker
            key={markerId}
            id={markerId}
            viewBox="0 0 12 12"
            refX={ARROW_TIP - ARROW_OVERLAP}
            refY="6"
            markerWidth="12"
            markerHeight="12"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M1 1.5 L11 6 L1 10.5 Z" className={markerId} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

export default memo(OrthogonalEdge);
