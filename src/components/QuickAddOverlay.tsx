import { NodeToolbar, Position, useConnection, useStore } from '@xyflow/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { quickCreateShape, SHAPE_ORDER, SHAPES, type ShapeType } from '../geometry/shapes';
import { SIDES, type Side } from '../geometry/types';
import { shapeOf, useDiagram } from '../store/diagramStore';
import ShapeIcon from './ShapeIcon';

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

/** How long to rest on a "+" before its shape menu slides out. */
const MENU_DELAY_MS = 350;
/** How long the menu survives the pointer leaving, so it can cross the gap to it. */
const MENU_HIDE_MS = 200;

/**
 * The "+" buttons around the hovered node. Rendered in screen space (not inside
 * the node) so they always sit above other nodes and keep a sensible size at any zoom.
 */
export default function QuickAddOverlay() {
  const hoveredId = useDiagram((s) => s.hoveredId);
  const editing = useDiagram((s) => s.editingId !== null && s.editingId === s.hoveredId);
  const dragging = useDiagram((s) => s.isDragging);
  const sourceShape = useDiagram((s) => {
    const node = s.nodes.find((n) => n.id === s.hoveredId);
    return node ? shapeOf(node) : null;
  });
  const connecting = useConnection((c) => c.inProgress);
  const scale = useStore((s) => controlScale(s.transform[2]));

  if (!hoveredId || !sourceShape || editing || dragging || connecting) return null;
  const defaultShape = quickCreateShape(sourceShape);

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
          <QuickAddButton nodeId={hoveredId} side={side} defaultShape={defaultShape} />
        </NodeToolbar>
      ))}
    </>
  );
}

interface QuickAddButtonProps {
  nodeId: string;
  side: Side;
  defaultShape: ShapeType;
}

/**
 * Click: add the default shape. Rest on it: a shape menu slides out (default
 * highlighted) to pick something else.
 */
function QuickAddButton({ nodeId, side, defaultShape }: QuickAddButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const openTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(openTimer.current);
      clearTimeout(closeTimer.current);
    },
    [],
  );

  const create = (shape?: ShapeType) => {
    useDiagram.getState().quickCreate(nodeId, side, shape);
    useDiagram.getState().setHoveredId(null);
  };

  return (
    <span
      className="quick-add-wrap"
      onMouseEnter={() => {
        quickAddHover.keep();
        clearTimeout(closeTimer.current);
        openTimer.current = setTimeout(() => setMenuOpen(true), MENU_DELAY_MS);
      }}
      onMouseLeave={() => {
        clearTimeout(openTimer.current);
        closeTimer.current = setTimeout(() => setMenuOpen(false), MENU_HIDE_MS);
        quickAddHover.leave();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="quick-add"
        aria-label={`Add connected box ${side}`}
        title={`Add ${SHAPES[defaultShape].label} (rest here to pick a shape)`}
        onClick={(e) => {
          e.stopPropagation();
          create();
        }}
      >
        {/* Fills the button and draws the + in its own centre, so it stays centred at any size. */}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 7v10M7 12h10" />
        </svg>
      </button>
      {menuOpen && (
        <div className={`quick-add-menu quick-add-menu-${side}`} role="group" aria-label={`Add shape ${side}`}>
          {SHAPE_ORDER.map((shape) => (
            <button
              key={shape}
              type="button"
              className={shape === defaultShape ? 'menu-shape is-current' : 'menu-shape'}
              title={SHAPES[shape].label}
              aria-label={SHAPES[shape].label}
              onClick={(e) => {
                e.stopPropagation();
                create(shape);
              }}
            >
              <ShapeIcon shape={shape} />
            </button>
          ))}
        </div>
      )}
    </span>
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
