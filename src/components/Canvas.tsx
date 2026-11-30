import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  ReactFlow,
  useConnection,
  useReactFlow,
  ViewportPortal,
  type Edge,
  type FinalConnectionState,
  type IsValidConnection,
  type XYPosition,
} from '@xyflow/react';
import { useCallback, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { ShapeType } from '../geometry/shapes';
import { pickSides } from '../geometry/anchors';
import { parseHandleId, type Port } from '../geometry/ports';
import { nodeRect, shapeOf, useDiagram, type BoxNode as BoxNodeType, type FlowEdge } from '../store/diagramStore';
import AlignmentGuides from './AlignmentGuides';
import ContextMenu, { type MenuEntry, type MenuItem } from './ContextMenu';
import OrthogonalEdge, { ArrowMarkers } from './edges/OrthogonalEdge';
import QuickAddOverlay, { quickAddHover, ZoomCssVariables } from './QuickAddOverlay';
import BoxNode from './nodes/BoxNode';
import { SHAPE_DRAG_TYPE } from './Toolbar';

const nodeTypes = { box: BoxNode };
const edgeTypes = { orthogonal: OrthogonalEdge };

/** Movement (px) beyond which a right-button press counts as a pan, not a click. */
const RIGHT_DRAG_THRESHOLD = 4;

type MenuState =
  | { kind: 'pane'; x: number; y: number; flow: XYPosition }
  | { kind: 'node'; x: number; y: number; id: string }
  | { kind: 'edge'; x: number; y: number; id: string }
  | { kind: 'selection'; x: number; y: number };

type PointerLike = { clientX: number; clientY: number };

function pointerOf(event: MouseEvent | TouchEvent): PointerLike {
  return 'changedTouches' in event ? event.changedTouches[0] : event;
}

/**
 * The connection dot under the pointer, if any: dropping an arrow end exactly
 * on one pins the arrow to that point.
 */
function handleAt({ clientX, clientY }: PointerLike): (Port & { nodeId: string }) | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const handle = el.closest<HTMLElement>('.react-flow__handle.handle');
    const nodeId = handle?.dataset.nodeid;
    const port = parseHandleId(handle?.dataset.handleid);
    if (nodeId && port) return { nodeId, side: port.side, offset: port.offset };
  }
  return null;
}

/** The id of the box under the pointer, if any (used for "drop anywhere on the box"). */
function nodeIdAt({ clientX, clientY }: PointerLike, exclude?: string): string | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const node = el.closest<HTMLElement>('.react-flow__node');
    if (node?.dataset.id && node.dataset.id !== exclude) return node.dataset.id;
  }
  return null;
}

const isValidConnection: IsValidConnection<FlowEdge> = (c) => c.source !== c.target;

function blurEditor() {
  const { editingId, editingEdgeId } = useDiagram.getState();
  if ((editingId || editingEdgeId) && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

export default function Canvas() {
  const nodes = useDiagram((s) => s.nodes);
  const edges = useDiagram((s) => s.edges);
  const onNodesChange = useDiagram((s) => s.onNodesChange);
  const onEdgesChange = useDiagram((s) => s.onEdgesChange);
  const connecting = useConnection((c) => c.inProgress);
  // Arrow end handles (for re-routing) only make sense when one arrow is selected on its own.
  const singleEdgeSelected = useDiagram(
    (s) => !s.nodes.some((n) => n.selected) && s.edges.filter((e) => e.selected).length === 1,
  );
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const rightDownAt = useRef<PointerLike | null>(null);
  const [hadNodesOnLoad] = useState(() => nodes.length > 0);
  // Mark pinned ends so the selected arrow's end handles can show which ends are locked.
  const displayEdges = useMemo(
    () =>
      edges.map((e) => {
        const className = [e.data?.sourceSide && 'pinned-source', e.data?.targetSide && 'pinned-target'].filter(Boolean).join(' ');
        return className ? { ...e, className } : e;
      }),
    [edges],
  );

  useKeyboardShortcuts();

  const closeMenu = useCallback(() => setMenu(null), []);

  /** True if the right button moved far enough since it went down to count as a pan. */
  const wasRightDrag = (e: PointerLike) => {
    const start = rightDownAt.current;
    rightDownAt.current = null;
    return !!start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > RIGHT_DRAG_THRESHOLD;
  };

  // --- Connecting -----------------------------------------------------------
  // New arrows are handled entirely in onConnectEnd, which knows exactly where they were dropped.
  // (React Flow still calls onConnect when snapping to a dot, so it must exist.)
  const onConnect = useCallback(() => {}, []);

  // A dragged-out arrow is locked at both ends: to the dot it started from, and to the dot it was
  // dropped on (the one the preview snapped to, or the one under the pointer). Dropped on a shape's
  // body, it locks to the side facing the source.
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      const fromPort = parseHandleId(state.fromHandle?.id);
      if (!state.fromNode || !fromPort) return;
      const from = state.fromNode.id;
      const sourceSide = fromPort.side;
      const sourceOffset = fromPort.offset;
      const pointer = pointerOf(event);
      const { connect, nodes } = useDiagram.getState();

      const toPort = parseHandleId(state.toHandle?.id);
      if (state.isValid && state.toHandle && toPort && state.toHandle.nodeId !== from) {
        return connect(from, state.toHandle.nodeId, {
          sourceSide,
          sourceOffset,
          targetSide: toPort.side,
          targetOffset: toPort.offset,
        });
      }
      const dot = handleAt(pointer);
      if (dot && dot.nodeId !== from) {
        return connect(from, dot.nodeId, { sourceSide, sourceOffset, targetSide: dot.side, targetOffset: dot.offset });
      }

      const target = nodes.find((n) => n.id === nodeIdAt(pointer, from));
      const source = nodes.find((n) => n.id === from);
      if (!target || !source) return;
      connect(from, target.id, { sourceSide, sourceOffset, targetSide: pickSides(nodeRect(source), nodeRect(target)).target });
    },
    [],
  );

  // Re-routing an arrow end is handled entirely in onReconnectEnd, which knows exactly where it
  // was dropped. (onReconnect must exist for React Flow to offer the end handles at all.)
  const onReconnect = useCallback(() => {}, []);

  // `fixedEnd` is the end that stayed put; the other end was dragged. Dropped on a connection
  // dot: pin the end to that point. Dropped on a shape's body: make it automatic. Elsewhere: no change.
  const onReconnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, edge: Edge, fixedEnd: 'source' | 'target') => {
      const pointer = pointerOf(event);
      const dragged = fixedEnd === 'source' ? 'target' : 'source';
      const { reconnect } = useDiagram.getState();
      const dot = handleAt(pointer);
      if (dot) return reconnect(edge.id, dragged, dot.nodeId, dot.side, dot.offset);
      const node = nodeIdAt(pointer);
      if (node) reconnect(edge.id, dragged, node, null);
    },
    [],
  );

  // --- Dragging (one undo step per drag) -----------------------------------
  const onDragStart = useCallback(() => {
    blurEditor();
    setMenu(null);
    const { beginAction, setDragging } = useDiagram.getState();
    setDragging(true);
    beginAction();
  }, []);
  const onDragStop = useCallback(() => {
    const { endAction, clearGuides, setDragging } = useDiagram.getState();
    clearGuides();
    setDragging(false);
    endAction();
  }, []);

  // --- Context menus ----------------------------------------------------------
  const onPaneContextMenu = (e: ReactMouseEvent | MouseEvent) => {
    e.preventDefault();
    if (wasRightDrag(e)) return;
    blurEditor();
    setMenu({ kind: 'pane', x: e.clientX, y: e.clientY, flow: screenToFlowPosition({ x: e.clientX, y: e.clientY }) });
  };

  const onNodeContextMenu = (e: ReactMouseEvent, node: BoxNodeType) => {
    e.preventDefault();
    if (wasRightDrag(e)) return;
    blurEditor();
    if (!node.selected) useDiagram.getState().selectOnly(node.id);
    setMenu({ kind: 'node', x: e.clientX, y: e.clientY, id: node.id });
  };

  const onEdgeContextMenu = (e: ReactMouseEvent, edge: FlowEdge) => {
    e.preventDefault();
    if (wasRightDrag(e)) return;
    blurEditor();
    const { nodes, edges } = useDiagram.getState();
    useDiagram.setState({
      nodes: nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      edges: edges.map((x) => (x.selected === (x.id === edge.id) ? x : { ...x, selected: x.id === edge.id })),
    });
    setMenu({ kind: 'edge', x: e.clientX, y: e.clientY, id: edge.id });
  };

  const onSelectionContextMenu = (e: ReactMouseEvent) => {
    e.preventDefault();
    if (wasRightDrag(e)) return;
    setMenu({ kind: 'selection', x: e.clientX, y: e.clientY });
  };

  const menuItems = useMemo((): MenuEntry[] => {
    if (!menu) return [];
    const s = useDiagram.getState();
    const editItems: MenuItem[] = [
      { label: 'Copy', shortcut: 'Ctrl+C', onSelect: s.copySelected },
      { label: 'Duplicate', shortcut: 'Ctrl+D', onSelect: s.duplicateSelected },
      { label: 'Delete', shortcut: 'Del', danger: true, onSelect: s.deleteSelected },
    ];
    switch (menu.kind) {
      case 'pane':
        return [
          { kind: 'shapes', label: 'Add shape here', onPick: (shape) => s.addBox(menu.flow, shape) },
          { label: 'Paste', shortcut: 'Ctrl+V', disabled: !s.clipboard, onSelect: s.paste },
          { label: 'Select all', shortcut: 'Ctrl+A', disabled: s.nodes.length === 0, onSelect: s.selectAll },
          { label: 'Fit to screen', disabled: s.nodes.length === 0, onSelect: () => fitView({ padding: 0.2, maxZoom: 1, duration: 300 }) },
          { label: 'Export as image…', shortcut: 'Ctrl+Shift+E', disabled: s.nodes.length === 0, onSelect: () => s.setExportOpen(true) },
        ];
      case 'node': {
        const node = s.nodes.find((n) => n.id === menu.id);
        const multiple = s.nodes.filter((n) => n.selected).length > 1;
        return [
          ...(multiple ? [] : [{ label: 'Edit text', shortcut: 'Enter', onSelect: () => s.startEditing(menu.id) }]),
          { kind: 'shapes', label: 'Change shape', current: node && !multiple ? shapeOf(node) : undefined, onPick: s.setShape },
          ...editItems,
        ];
      }
      case 'selection':
        return [{ kind: 'shapes', label: 'Change shape', onPick: s.setShape }, ...editItems];
      case 'edge': {
        const edge = s.edges.find((e) => e.id === menu.id);
        const pinned = !!(edge?.data?.sourceSide || edge?.data?.targetSide);
        return [
          { label: edge?.data?.label ? 'Edit label' : 'Add label', shortcut: 'Enter', onSelect: () => s.startEditingLabel(menu.id) },
          {
            label: edge?.data?.doubleHeaded ? 'Make single-headed' : 'Make double-headed',
            onSelect: () => s.toggleDoubleHeaded(menu.id),
          },
          { label: 'Reset connection points', disabled: !pinned, onSelect: () => s.resetConnectionPoints(menu.id) },
          { label: 'Delete arrow', shortcut: 'Del', danger: true, onSelect: s.deleteSelected },
        ];
      }
    }
  }, [menu, fitView]);

  return (
    <div
      className={['canvas', connecting && 'is-connecting', singleEdgeSelected && 'single-edge-selected']
        .filter(Boolean)
        .join(' ')}
      onPointerDownCapture={(e) => {
        if (e.button === 2) rightDownAt.current = { clientX: e.clientX, clientY: e.clientY };
      }}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(SHAPE_DRAG_TYPE)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const shape = e.dataTransfer.getData(SHAPE_DRAG_TYPE) as ShapeType;
        if (!shape) return;
        e.preventDefault();
        useDiagram.getState().addBox(screenToFlowPosition({ x: e.clientX, y: e.clientY }), shape);
      }}
    >
      <ReactFlow<BoxNodeType, FlowEdge>
        nodes={nodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        onReconnect={onReconnect}
        onReconnectEnd={onReconnectEnd}
        isValidConnection={isValidConnection}
        onNodeDragStart={onDragStart}
        onNodeDragStop={onDragStop}
        onSelectionDragStart={onDragStart}
        onSelectionDragStop={onDragStop}
        onSelectionStart={blurEditor}
        onPaneClick={blurEditor}
        onPaneContextMenu={onPaneContextMenu}
        onNodeContextMenu={onNodeContextMenu}
        onEdgeContextMenu={onEdgeContextMenu}
        onSelectionContextMenu={onSelectionContextMenu}
        onEdgeDoubleClick={(e, edge) => {
          e.stopPropagation();
          useDiagram.getState().startEditingLabel(edge.id);
        }}
        onNodeMouseEnter={(_, node) => quickAddHover.enter(node.id)}
        onNodeMouseLeave={quickAddHover.leave}
        onMove={(_, viewport) => useDiagram.getState().setZoom(viewport.zoom)}
        connectionMode={ConnectionMode.Loose}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ strokeWidth: 1.5, strokeDasharray: '5 4' }}
        connectionRadius={12}
        edgesReconnectable
        reconnectRadius={14}
        panOnDrag={[1, 2]}
        selectionOnDrag
        panOnScroll={false}
        zoomOnScroll
        zoomOnPinch
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
        minZoom={0.1}
        maxZoom={4}
        fitView={hadNodesOnLoad}
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        colorMode="system"
        attributionPosition="top-right"
      >
        {/* Inside the viewport so image exports (which copy the viewport) include the arrowheads. */}
        <ViewportPortal>
          <ArrowMarkers />
        </ViewportPortal>
        {/* GRID_GAP / GRID_DOT_RADIUS in exportImage.ts match this. */}
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} />
        <Controls position="bottom-left" showInteractive={false} fitViewOptions={{ padding: 0.2, maxZoom: 1, duration: 300 }} />
        <AlignmentGuides />
        <QuickAddOverlay />
        <ZoomCssVariables />
      </ReactFlow>

      {nodes.length === 0 && (
        <div className="empty-hint" aria-hidden="true">
          <p className="empty-hint-title">Start your diagram</p>
          <p>
            Pick a shape above, or right-click the canvas.
            <br />
            Right-drag to pan · scroll to zoom
          </p>
        </div>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={closeMenu} />}
    </div>
  );
}
