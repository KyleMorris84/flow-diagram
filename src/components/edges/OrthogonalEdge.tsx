import { BaseEdge, EdgeLabelRenderer, Position, useStoreApi, type EdgeProps } from '@xyflow/react';
import { memo, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { axisDirection, labelAnchor, roundedPath, routeOrthogonal } from '../../geometry/routing';
import type { Point, Rect, Side } from '../../geometry/types';
import { useShallow } from 'zustand/react/shallow';
import { nodeRect, useDiagram, type FlowEdge } from '../../store/diagramStore';
import InlineEditor from '../InlineEditor';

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
/** Space between a label and its line. */
const LABEL_GAP = 6;

const SIDE_OF: Record<Position, Side> = {
  [Position.Top]: 'top',
  [Position.Right]: 'right',
  [Position.Bottom]: 'bottom',
  [Position.Left]: 'left',
};

/** Rounds away React Flow's floating-point noise (e.g. 359.99995) so level ends really are level. */
const snap = (v: number) => Math.round(v * 100) / 100;

/** Moves a point `d` pixels towards the shape on the given side (negative = away). */
function inward(x: number, y: number, side: Position, d: number): Point {
  x = snap(x);
  y = snap(y);
  switch (side) {
    case Position.Top:
      return { x, y: y + d };
    case Position.Bottom:
      return { x, y: y - d };
    case Position.Left:
      return { x: x + d, y };
    case Position.Right:
      return { x: x - d, y };
  }
}

/** A node's box from the diagram store (which always has one), as a stable tuple. */
function useNodeRect(id: string): Rect | null {
  const [x, y, width, height] = useDiagram(
    useShallow((s) => {
      const node = s.nodes.find((n) => n.id === id);
      if (!node) return [NaN, NaN, NaN, NaN];
      const r = nodeRect(node);
      return [r.x, r.y, r.width, r.height];
    }),
  );
  return Number.isNaN(x) ? null : { x, y, width, height };
}

/** Stand-in box for an end whose shape isn't known: still gives a right-angled route. */
function pointRect(p: Point): Rect {
  return { x: p.x - 1, y: p.y - 1, width: 2, height: 2 };
}

/** Pulls the last point back along the final segment. */
function shortenEnd(points: Point[], by: number): Point[] {
  if (points.length < 2) return points;
  const a = points[points.length - 2];
  const b = points[points.length - 1];
  const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  if (length <= by) return points;
  const dir = axisDirection(a, b);
  return [...points.slice(0, -1), { x: b.x - dir.x * by, y: b.y - dir.y * by }];
}

/** Pulls the first point forward along the first segment. */
function shortenStart(points: Point[], by: number): Point[] {
  return shortenEnd([...points].reverse(), by).reverse();
}

/**
 * Right-angled arrow, routed around both shapes it connects. Which sides it
 * attaches to is decided in the store (see anchorSides); this draws the route
 * and the optional label.
 */
function OrthogonalEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
}: EdgeProps<FlowEdge>) {
  const sourceRect = useNodeRect(source);
  const targetRect = useNodeRect(target);

  // Start exactly on the source's edge; the arrowhead's tip sits exactly on the target's edge.
  const start = inward(sourceX, sourceY, sourcePosition, SOURCE_HANDLE_SIZE / 2);
  const end = inward(targetX, targetY, targetPosition, TARGET_HANDLE_SIZE / 2);

  const route = useMemo(
    () =>
      routeOrthogonal(
        { point: start, side: SIDE_OF[sourcePosition], rect: sourceRect ?? pointRect(start) },
        { point: end, side: SIDE_OF[targetPosition], rect: targetRect ?? pointRect(end) },
      ).points,
    // Recompute only when the geometry actually changes.
    [
      start.x, start.y, end.x, end.y, sourcePosition, targetPosition,
      sourceRect?.x, sourceRect?.y, sourceRect?.width, sourceRect?.height,
      targetRect?.x, targetRect?.y, targetRect?.width, targetRect?.height,
    ],
  );

  // Each arrowhead's tip sits on the shape's edge, so the line stops inside the head.
  const doubleHeaded = !!data?.doubleHeaded;
  const trimmed = shortenEnd(doubleHeaded ? shortenStart(route, ARROW_OVERLAP) : route, ARROW_OVERLAP);
  const path = roundedPath(trimmed, 10);
  const marker = selected ? 'url(#flow-arrow-selected)' : 'url(#flow-arrow)';
  const anchor = labelAnchor(route);

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={selected ? 'flow-edge is-selected' : 'flow-edge'}
        markerEnd={marker}
        // The marker uses orient="auto-start-reverse", so at the start it points outwards.
        markerStart={doubleHeaded ? marker : undefined}
        interactionWidth={18}
      />
      <EdgeLabel id={id} anchor={anchor} label={data?.label} offset={data?.labelOffset} selected={!!selected} />
    </>
  );
}

interface EdgeLabelProps {
  id: string;
  anchor: ReturnType<typeof labelAnchor>;
  label?: string;
  offset?: Point;
  selected: boolean;
}

/**
 * An arrow's text. Sits above horizontal lines and to the right of vertical
 * ones; drag it to move it (remembered as an offset, so it follows the arrow).
 */
function EdgeLabel({ id, anchor, label, offset, selected }: EdgeLabelProps) {
  const editing = useDiagram((s) => s.editingEdgeId === id);
  const store = useStoreApi();
  const drag = useRef<{ x: number; y: number; from: Point; moved: boolean } | null>(null);
  if (!label && !editing) return null;

  const horizontal = anchor.orientation === 'horizontal';
  const x = anchor.x + (offset?.x ?? 0) + (horizontal ? 0 : LABEL_GAP);
  const y = anchor.y + (offset?.y ?? 0) - (horizontal ? LABEL_GAP : 0);
  const transform = `translate(${x}px, ${y}px) ${horizontal ? 'translate(-50%, -100%)' : 'translate(0, -50%)'}`;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.stopPropagation();
    useDiagram.getState().selectEdgeOnly(id);
    drag.current = { x: e.clientX, y: e.clientY, from: offset ?? { x: 0, y: 0 }, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const zoom = store.getState().transform[2];
    const dx = (e.clientX - d.x) / zoom;
    const dy = (e.clientY - d.y) / zoom;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 2) return;
      d.moved = true;
      useDiagram.getState().beginAction(); // one undo step per drag
    }
    useDiagram.getState().setLabelOffset(id, { x: Math.round(d.from.x + dx), y: Math.round(d.from.y + dy) });
  };

  const onPointerUp = () => {
    if (drag.current?.moved) useDiagram.getState().endAction();
    drag.current = null;
  };

  return (
    <EdgeLabelRenderer>
      <div
        className={['edge-label', 'nodrag', 'nopan', selected && 'is-selected', editing && 'is-editing'].filter(Boolean).join(' ')}
        data-edge-id={id}
        style={{ transform }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          useDiagram.getState().startEditingLabel(id);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {editing ? (
          <InlineEditor
            className="edge-label-text"
            ariaLabel="Arrow label"
            initialText={() => useDiagram.getState().edges.find((ed) => ed.id === id)?.data?.label ?? ''}
            onInput={(text) => useDiagram.getState().setEdgeLabel(id, text)}
            onDone={() => useDiagram.getState().stopEditingLabel()}
          />
        ) : (
          <div className="edge-label-text">{label}</div>
        )}
      </div>
    </EdgeLabelRenderer>
  );
}

/** Arrowhead definitions shared by every edge. */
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
