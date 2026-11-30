import { BaseEdge, EdgeLabelRenderer, Position, useStoreApi, type EdgeProps } from '@xyflow/react';
import { memo, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { axisDirection, nearestFraction, pointAlong, roundedPath, routeOrthogonal } from '../../geometry/routing';
import type { Axis } from '../../geometry/axis';
import { snapRect } from '../../geometry/snap';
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
      <EdgeLabel
        id={id}
        route={route}
        label={data?.label}
        t={data?.labelT}
        offset={data?.labelOffset}
        selected={!!selected}
      />
    </>
  );
}

/** Screen pixels within which a dragged label snaps (the same as shapes). */
const SNAP_SCREEN_PX = 6;

interface LabelDrag {
  x: number;
  y: number;
  /** The label's centre when the drag started, in canvas coordinates. */
  from: Point;
  size: { width: number; height: number };
  /** Shapes and other labels to line up with. */
  others: Rect[];
  moved: boolean;
}

/** Boxes of every other arrow label, in canvas coordinates. */
function labelRects(store: ReturnType<typeof useStoreApi>, exceptId: string): Rect[] {
  const { domNode, transform } = store.getState();
  const origin = domNode?.getBoundingClientRect();
  if (!domNode || !origin) return [];
  const [tx, ty, zoom] = transform;
  return [...domNode.querySelectorAll<HTMLElement>('.edge-label')]
    .filter((el) => el.dataset.edgeId !== exceptId)
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { x: (r.left - origin.left - tx) / zoom, y: (r.top - origin.top - ty) / zoom, width: r.width / zoom, height: r.height / zoom };
    });
}

/**
 * Snapping for a dragged label: first onto its own line (centred on it), then
 * into line with shapes and other labels, with the usual guides and spacing markers.
 */
function snapLabel(centre: Point, size: { width: number; height: number }, route: Point[], others: Rect[], threshold: number) {
  let dx = 0;
  let dy = 0;
  const axes: Axis[] = ['x', 'y'];
  const near = pointAlong(route, nearestFraction(route, centre));
  if (near.orientation === 'horizontal' && Math.abs(centre.y - near.y) <= threshold) {
    dy = near.y - centre.y;
    axes.splice(axes.indexOf('y'), 1);
  } else if (near.orientation === 'vertical' && Math.abs(centre.x - near.x) <= threshold) {
    dx = near.x - centre.x;
    axes.splice(axes.indexOf('x'), 1);
  }
  const rect = { x: centre.x + dx - size.width / 2, y: centre.y + dy - size.height / 2, ...size };
  const snap = snapRect(rect, others, threshold, axes);
  return { ...snap, dx: dx + snap.dx, dy: dy + snap.dy };
}

interface EdgeLabelProps {
  id: string;
  /** The arrow's full route (corners only). */
  route: Point[];
  label?: string;
  /** Set once dragged: how far along the arrow the label hangs (0–1). */
  t?: number;
  offset?: Point;
  selected: boolean;
}

/**
 * An arrow's text. By default it sits halfway along the arrow: above a
 * horizontal line, to the right of a vertical one. Dragged, it remembers how
 * far along the arrow it is (as a fraction of the length) and its offset from
 * there, so it slides along with the line and keeps its place as it stretches.
 */
function EdgeLabel({ id, route, label, t, offset, selected }: EdgeLabelProps) {
  const editing = useDiagram((s) => s.editingEdgeId === id);
  const store = useStoreApi();
  const drag = useRef<LabelDrag | null>(null);
  if (!label && !editing) return null;

  let transform: string;
  let centreOf: (el: HTMLElement) => Point;
  if (t !== undefined) {
    // Dragged: centred on its spot.
    const at = pointAlong(route, t);
    const centre = { x: at.x + (offset?.x ?? 0), y: at.y + (offset?.y ?? 0) };
    transform = `translate(${centre.x}px, ${centre.y}px) translate(-50%, -50%)`;
    centreOf = () => centre;
  } else {
    // Default (or an older diagram's offset from the default spot).
    const anchor = pointAlong(route, 0.5);
    const horizontal = anchor.orientation === 'horizontal';
    const x = anchor.x + (offset?.x ?? 0) + (horizontal ? 0 : LABEL_GAP);
    const y = anchor.y + (offset?.y ?? 0) - (horizontal ? LABEL_GAP : 0);
    transform = `translate(${x}px, ${y}px) ${horizontal ? 'translate(-50%, -100%)' : 'translate(0, -50%)'}`;
    centreOf = (el) => (horizontal ? { x, y: y - el.offsetHeight / 2 } : { x: x + el.offsetWidth / 2, y });
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.stopPropagation();
    useDiagram.getState().selectEdgeOnly(id);
    const el = e.currentTarget;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      from: centreOf(el),
      size: { width: el.offsetWidth, height: el.offsetHeight },
      // Nothing else moves during the drag, so the snap targets are measured once.
      others: [...useDiagram.getState().nodes.map(nodeRect), ...labelRects(store, id)],
      moved: false,
    };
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
    const centre = { x: d.from.x + dx, y: d.from.y + dy };
    const { snapDisabled } = useDiagram.getState();
    const snap = snapDisabled ? null : snapLabel(centre, d.size, route, d.others, SNAP_SCREEN_PX / zoom);
    if (snap) {
      centre.x += snap.dx;
      centre.y += snap.dy;
    }
    useDiagram.setState({ guides: snap?.guides ?? [], spacings: snap?.spacings ?? [] });
    // Hang the label off the nearest point on the arrow, keeping its centre where it was put.
    const nextT = Math.round(nearestFraction(route, centre) * 10000) / 10000;
    const at = pointAlong(route, nextT);
    const round = (v: number) => Math.round(v * 100) / 100;
    useDiagram.getState().setLabelPosition(id, nextT, { x: round(centre.x - at.x), y: round(centre.y - at.y) });
  };

  const onPointerUp = () => {
    if (drag.current?.moved) {
      useDiagram.getState().clearGuides();
      useDiagram.getState().endAction();
    }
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
