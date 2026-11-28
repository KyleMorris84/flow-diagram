import { NodeToolbar, Position, useConnection, useStore } from '@xyflow/react';
import { useLayoutEffect } from 'react';
import { SIDES, type Side } from '../geometry/types';
import { useDiagram } from '../store/diagramStore';

const POSITION: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

/** Screen pixels between the node's edge and the "+" button, at 100% zoom. */
const OFFSET = 14;

/**
 * How big on-canvas controls (the "+" buttons, connection points, selection
 * frame, resize handles) are drawn, relative to their size at 100% zoom. They
 * grow gently with zoom, so they feel attached to the diagram without becoming
 * huge when zoomed in or vanishing when zoomed out.
 */
export function controlScale(zoom: number): number {
  return Math.min(1.6, Math.max(0.85, Math.sqrt(zoom)));
}

/** How long the buttons linger after the pointer leaves, so it can travel to them. */
const HIDE_DELAY_MS = 300;

let hideTimer: ReturnType<typeof setTimeout> | undefined;

/** Hover tracking shared by the nodes (via Canvas) and the buttons themselves. */
export const quickAddHover = {
  enter(id: string) {
    clearTimeout(hideTimer);
    useDiagram.getState().setHoveredId(id);
  },
  keep() {
    clearTimeout(hideTimer);
  },
  leave() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => useDiagram.getState().setHoveredId(null), HIDE_DELAY_MS);
  },
};

/**
 * The "+" buttons around the hovered node. Rendered in screen space (not inside
 * the node) so they stay the same size at any zoom and always sit above other nodes.
 */
export default function QuickAddOverlay() {
  const hoveredId = useDiagram((s) => s.hoveredId);
  const editing = useDiagram((s) => s.editingId !== null && s.editingId === s.hoveredId);
  const dragging = useDiagram((s) => s.isDragging);
  const exists = useDiagram((s) => s.nodes.some((n) => n.id === s.hoveredId));
  const quickCreate = useDiagram((s) => s.quickCreate);
  const connecting = useConnection((c) => c.inProgress);
  const scale = useStore((s) => controlScale(s.transform[2]));

  if (!hoveredId || !exists || editing || dragging || connecting) return null;

  return (
    <>
      {SIDES.map((side) => (
        <NodeToolbar
          key={side}
          nodeId={hoveredId}
          isVisible
          position={POSITION[side]}
          offset={OFFSET * scale}
          className="quick-add-toolbar"
          style={{ zIndex: 1000 }}
        >
          <button
            type="button"
            className="quick-add"
            aria-label={`Add connected box ${side}`}
            title="Add connected box"
            onMouseEnter={quickAddHover.keep}
            onMouseLeave={quickAddHover.leave}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              quickCreate(hoveredId, side);
              useDiagram.getState().setHoveredId(null);
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </button>
        </NodeToolbar>
      ))}
    </>
  );
}

/**
 * Publishes the canvas zoom as CSS variables for sizing controls:
 * --ui-scale for screen-space controls, --ctrl-scale for controls inside the
 * zoomed canvas (it cancels out the zoom, then applies --ui-scale).
 */
export function ZoomCssVariables() {
  const zoom = useStore((s) => s.transform[2]);
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const ui = controlScale(zoom);
    root.setProperty('--ui-scale', String(ui));
    root.setProperty('--ctrl-scale', String(ui / zoom));
  }, [zoom]);
  return null;
}
