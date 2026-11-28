import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  ReactFlow,
  useConnection,
  useReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type IsValidConnection,
  type XYPosition,
} from '@xyflow/react';
import { useCallback, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { ShapeType } from '../geometry/shapes';
import { shapeOf, useDiagram, type BoxNode as BoxNodeType, type FlowEdge } from '../store/diagramStore';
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
  if (useDiagram.getState().editingId && document.activeElement instanceof HTMLElement) {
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

  useKeyboardShortcuts();

  const closeMenu = useCallback(() => setMenu(null), []);

  /** True if the right button moved far enough since it went down to count as a pan. */
  const wasRightDrag = (e: PointerLike) => {
    const start = rightDownAt.current;
    rightDownAt.current = null;
    return !!start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > RIGHT_DRAG_THRESHOLD;
  };

  // --- Connecting -----------------------------------------------------------
  const onConnect = useCallback((c: Connection) => useDiagram.getState().connect(c.source, c.target), []);

  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    if (state.isValid || !state.fromNode) return;
    const target = nodeIdAt(pointerOf(event), state.fromNode.id);
    if (target) useDiagram.getState().connect(state.fromNode.id, target);
  }, []);

  const onReconnect = useCallback(
    (old: Edge, c: Connection) => useDiagram.getState().reconnect(old.id, c.source, c.target),
    [],
  );

  // `fixedEnd` is the end that stayed put; the other end was dragged.
  const onReconnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, edge: Edge, fixedEnd: 'source' | 'target', state: FinalConnectionState) => {
      if (state.isValid) return;
      const dropped = nodeIdAt(pointerOf(event));
      if (!dropped) return;
      const { reconnect } = useDiagram.getState();
      if (fixedEnd === 'source') reconnect(edge.id, edge.source, dropped);
      else reconnect(edge.id, dropped, edge.target);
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
      case 'edge':
        return [{ label: 'Delete arrow', shortcut: 'Del', danger: true, onSelect: s.deleteSelected }];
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
      <ArrowMarkers />
      <ReactFlow<BoxNodeType, FlowEdge>
        nodes={nodes}
        edges={edges}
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
        onNodeMouseEnter={(_, node) => quickAddHover.enter(node.id)}
        onNodeMouseLeave={quickAddHover.leave}
        onMove={(_, viewport) => useDiagram.getState().setZoom(viewport.zoom)}
        connectionMode={ConnectionMode.Loose}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ strokeWidth: 1.5, strokeDasharray: '5 4' }}
        connectionRadius={24}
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
