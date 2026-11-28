import { BaseEdge, getSmoothStepPath, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowEdge } from '../../store/diagramStore';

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
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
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
            refX="11"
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
