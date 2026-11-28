import {
  applyEdgeChanges,
  applyNodeChanges,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type XYPosition,
} from '@xyflow/react';
import { create } from 'zustand';
import { pickSides } from '../geometry/anchors';
import type { GuideLine } from '../geometry/guides';
import { quickCreatePosition } from '../geometry/placement';
import { quickCreateShape, SHAPES, type ShapeType } from '../geometry/shapes';
import { snapRect } from '../geometry/snap';
import type { SpacingMarker } from '../geometry/spacing';
import { rectsOverlap, type Rect, type Side } from '../geometry/types';
import { loadDiagram } from './persistence';

const SNAP_SCREEN_PX = 6;
const HISTORY_LIMIT = 100;
const PASTE_OFFSET = 24;

export type BoxData = {
  text: string;
  /** Missing means 'process' (diagrams saved before shapes existed). */
  shape?: ShapeType;
  /** Set once the user resizes the box: width is fixed and text wraps. */
  fixedWidth?: number;
  /** Set once the user resizes the box: height never drops below this. */
  minHeight?: number;
};
export type BoxNode = Node<BoxData, 'box'>;
export type FlowEdge = Edge<Record<string, never>, 'orthogonal'>;

export interface Snapshot {
  nodes: BoxNode[];
  edges: FlowEdge[];
}

interface DiagramState extends Snapshot {
  editingId: string | null;
  /** True when editing began by typing on a selected box (caret goes after the typed key). */
  caretAtEnd: boolean;
  guides: GuideLine[];
  spacings: SpacingMarker[];
  zoom: number;
  snapDisabled: boolean;
  /** The node whose "+" buttons are showing. */
  hoveredId: string | null;
  /** A node drag is in progress. */
  isDragging: boolean;
  past: Snapshot[];
  future: Snapshot[];
  pending: Snapshot | null;
  clipboard: Snapshot | null;
  pasteCount: number;

  onNodesChange: (changes: NodeChange<BoxNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<FlowEdge>[]) => void;
  setZoom: (zoom: number) => void;
  setSnapDisabled: (disabled: boolean) => void;
  setHoveredId: (id: string | null) => void;
  setDragging: (dragging: boolean) => void;
  clearGuides: () => void;

  addBox: (center: XYPosition, shape?: ShapeType) => string;
  quickCreate: (sourceId: string, side: Side) => string | null;
  connect: (source: string, target: string) => void;
  reconnect: (edgeId: string, source: string, target: string) => void;
  setText: (id: string, text: string) => void;
  /** Changes the shape of every selected node, keeping text, size and arrows. */
  setShape: (shape: ShapeType) => void;
  startEditing: (id: string, replaceWith?: string) => void;
  stopEditing: () => void;

  selectAll: () => void;
  clearSelection: () => void;
  selectOnly: (id: string) => void;
  deleteSelected: () => void;
  copySelected: () => void;
  paste: () => void;
  duplicateSelected: () => void;

  /** Record the current state as an undo step. Call before an instant change. */
  checkpoint: () => void;
  /** Start a continuous action (drag, resize, typing). */
  beginAction: () => void;
  /** Finish it: records one undo step if anything actually changed. */
  endAction: () => void;
  undo: () => void;
  redo: () => void;
}

const newId = () => crypto.randomUUID().slice(0, 8);

export const shapeOf = (node: BoxNode): ShapeType => node.data.shape ?? 'process';

export function nodeRect(node: BoxNode): Rect {
  const spec = SHAPES[shapeOf(node)];
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.measured?.width ?? node.width ?? node.data.fixedWidth ?? spec.minWidth,
    height: node.measured?.height ?? node.height ?? node.data.minHeight ?? spec.minHeight,
  };
}

/** Points every edge at the sides of its boxes that face each other. */
function withAnchors(edges: FlowEdge[], nodes: BoxNode[]): FlowEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let changed = false;
  const next = edges.map((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) return edge;
    const sides = pickSides(nodeRect(source), nodeRect(target));
    const sourceHandle = `s-${sides.source}`;
    const targetHandle = `t-${sides.target}`;
    if (edge.sourceHandle === sourceHandle && edge.targetHandle === targetHandle) return edge;
    changed = true;
    return { ...edge, sourceHandle, targetHandle };
  });
  return changed ? next : edges;
}

function makeEdge(source: string, target: string): FlowEdge {
  return { id: `e-${newId()}`, type: 'orthogonal', source, target };
}

/** Strips transient UI flags so snapshots only hold document content. */
export function cleanSnapshot({ nodes, edges }: Snapshot): Snapshot {
  return {
    nodes: nodes.map(({ selected: _s, dragging: _d, resizing: _r, ...n }) => n),
    edges: edges.map(({ selected: _s, ...e }) => e),
  };
}

function sameContent(a: Snapshot, b: Snapshot): boolean {
  const strip = (s: Snapshot) =>
    JSON.stringify({
      nodes: s.nodes.map(({ measured: _m, ...n }) => n),
      edges: s.edges,
    });
  return strip(cleanSnapshot(a)) === strip(cleanSnapshot(b));
}

const initial = loadDiagram();

/**
 * The snap offset applied on the latest drag frame. React Flow reports the raw
 * (unsnapped) position again when the drag ends, so we re-apply it then.
 */
let lastSnap = { dx: 0, dy: 0 };

export const useDiagram = create<DiagramState>()((set, get) => {
  const snapshot = (): Snapshot => cleanSnapshot({ nodes: get().nodes, edges: get().edges });

  const pushPast = (s: Snapshot) =>
    set((state) => ({ past: [...state.past, s].slice(-HISTORY_LIMIT), future: [] }));

  const setDocument = (nodes: BoxNode[], edges: FlowEdge[]) =>
    set({ nodes, edges: withAnchors(edges, nodes) });

  return {
    nodes: initial.nodes,
    edges: initial.edges,
    editingId: null,
    caretAtEnd: false,
    guides: [],
    spacings: [],
    zoom: 1,
    snapDisabled: false,
    hoveredId: null,
    isDragging: false,
    past: [],
    future: [],
    pending: null,
    clipboard: null,
    pasteCount: 0,

    onNodesChange: (incoming) => {
      const { nodes, edges, snapDisabled, zoom } = get();
      const dataUpdates = new Map<string, Partial<BoxData>>();
      const positionShifts = new Map<string, XYPosition>();

      // Resizing: keep the size in data so height can still grow with text.
      let changes = incoming.map((change) => {
        if (change.type === 'dimensions' && change.resizing && change.setAttributes && change.dimensions) {
          const { width, height } = change.dimensions;
          dataUpdates.set(change.id, { fixedWidth: Math.round(width), minHeight: Math.round(height) });
          return { ...change, setAttributes: undefined };
        }
        // Size changed by its content (typing, changing shape): grow/shrink around the
        // centre so the node stays lined up with its neighbours and arrows stay straight.
        // Manual resizes (resizing: true) are anchored by the handle instead.
        if (change.type === 'dimensions' && !change.resizing && change.dimensions) {
          const prev = nodes.find((n) => n.id === change.id)?.measured;
          if (prev?.width && prev?.height) {
            const dx = (change.dimensions.width - prev.width) / 2;
            const dy = (change.dimensions.height - prev.height) / 2;
            if (dx || dy) positionShifts.set(change.id, { x: dx, y: dy });
          }
        }
        return change;
      });

      // Dragging: snap the moving selection to alignment / equal-spacing guides.
      const dragging = changes.filter(
        (c): c is Extract<NodeChange<BoxNode>, { type: 'position' }> =>
          c.type === 'position' && !!c.dragging && !!c.position,
      );
      let guidesUpdate: Pick<DiagramState, 'guides' | 'spacings'> | null = null;
      if (dragging.length > 0) {
        const movingIds = new Set(dragging.map((c) => c.id));
        const byId = new Map(nodes.map((n) => [n.id, n]));
        const rects = dragging.map((c) => ({ ...nodeRect(byId.get(c.id)!), ...c.position! }));
        const minX = Math.min(...rects.map((r) => r.x));
        const minY = Math.min(...rects.map((r) => r.y));
        const bounds: Rect = {
          x: minX,
          y: minY,
          width: Math.max(...rects.map((r) => r.x + r.width)) - minX,
          height: Math.max(...rects.map((r) => r.y + r.height)) - minY,
        };
        if (snapDisabled) {
          lastSnap = { dx: 0, dy: 0 };
          guidesUpdate = { guides: [], spacings: [] };
        } else {
          // Only consider boxes reasonably near the one being dragged.
          const reach = 2000 / zoom;
          const area = { x: bounds.x - reach, y: bounds.y - reach, width: bounds.width + reach * 2, height: bounds.height + reach * 2 };
          const others = nodes
            .filter((n) => !movingIds.has(n.id))
            .map(nodeRect)
            .filter((r) => rectsOverlap(r, area));
          const snap = snapRect(bounds, others, SNAP_SCREEN_PX / zoom);
          changes = changes.map((c) =>
            c.type === 'position' && c.dragging && c.position
              ? { ...c, position: { x: c.position.x + snap.dx, y: c.position.y + snap.dy } }
              : c,
          );
          lastSnap = { dx: snap.dx, dy: snap.dy };
          guidesUpdate = { guides: snap.guides, spacings: snap.spacings };
        }
      } else if (changes.some((c) => c.type === 'position' && c.dragging === false && c.position)) {
        // Drag ended: keep the box where it was snapped to.
        const { dx, dy } = lastSnap;
        lastSnap = { dx: 0, dy: 0 };
        if (dx || dy) {
          changes = changes.map((c) =>
            c.type === 'position' && c.dragging === false && c.position
              ? { ...c, position: { x: c.position.x + dx, y: c.position.y + dy } }
              : c,
          );
        }
        guidesUpdate = { guides: [], spacings: [] };
      }

      let next = applyNodeChanges(changes, nodes);
      if (positionShifts.size > 0) {
        next = next.map((n) => {
          const shift = positionShifts.get(n.id);
          return shift ? { ...n, position: { x: n.position.x - shift.x, y: n.position.y - shift.y } } : n;
        });
      }
      if (dataUpdates.size > 0) {
        next = next.map((n) => (dataUpdates.has(n.id) ? { ...n, data: { ...n.data, ...dataUpdates.get(n.id) } } : n));
      }
      set({ nodes: next, edges: withAnchors(edges, next), ...(guidesUpdate ?? {}) });
    },

    onEdgesChange: (changes) => set({ edges: applyEdgeChanges(changes, get().edges) }),

    setZoom: (zoom) => set({ zoom }),
    setSnapDisabled: (snapDisabled) => set({ snapDisabled }),
    setHoveredId: (hoveredId) => {
      if (get().hoveredId !== hoveredId) set({ hoveredId });
    },
    setDragging: (isDragging) => set({ isDragging }),
    clearGuides: () => set({ guides: [], spacings: [] }),

    addBox: (center, shape = 'process') => {
      // Creating + typing the first text is one undo step: it ends when editing stops.
      get().beginAction();
      const id = newId();
      const { minWidth, minHeight } = SHAPES[shape];
      const node: BoxNode = {
        id,
        type: 'box',
        position: { x: Math.round(center.x - minWidth / 2), y: Math.round(center.y - minHeight / 2) },
        // Lets React Flow show the node on its first render so the editor can take focus at once.
        initialWidth: minWidth,
        initialHeight: minHeight,
        data: { text: '', ...(shape !== 'process' ? { shape } : {}) },
        selected: true,
      };
      const nodes = get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
      set({
        nodes: [...nodes, node],
        edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
        editingId: id,
        caretAtEnd: false,
      });
      return id;
    },

    quickCreate: (sourceId, side) => {
      const { nodes, edges } = get();
      const source = nodes.find((n) => n.id === sourceId);
      if (!source) return null;
      get().beginAction();
      const sourceRect = nodeRect(source);
      const shape = quickCreateShape(shapeOf(source));
      const spec = SHAPES[shape];
      // Same shape: copy the source's size if the user has set one. Otherwise use the default size.
      const fixedWidth = shape === shapeOf(source) ? source.data.fixedWidth : undefined;
      const size = fixedWidth
        ? { width: fixedWidth, height: Math.max(source.data.minHeight ?? spec.minHeight, sourceRect.height) }
        : { width: spec.minWidth, height: spec.minHeight };
      const others = nodes.filter((n) => n.id !== sourceId).map(nodeRect);
      const position = quickCreatePosition(sourceRect, side, size, others);
      const id = newId();
      const node: BoxNode = {
        id,
        type: 'box',
        position,
        initialWidth: size.width,
        initialHeight: size.height,
        data: {
          text: '',
          ...(shape !== 'process' ? { shape } : {}),
          ...(fixedWidth ? { fixedWidth, minHeight: size.height } : {}),
        },
        selected: true,
      };
      const nextNodes = [...nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), node];
      setDocument(nextNodes, [...edges, makeEdge(sourceId, id)]);
      set({ editingId: id, caretAtEnd: false });
      return id;
    },

    connect: (source, target) => {
      const { edges, nodes } = get();
      if (source === target) return;
      if (edges.some((e) => e.source === source && e.target === target)) return;
      get().checkpoint();
      setDocument(nodes, [...edges, makeEdge(source, target)]);
    },

    reconnect: (edgeId, source, target) => {
      const { edges, nodes } = get();
      if (source === target) return;
      if (edges.some((e) => e.id !== edgeId && e.source === source && e.target === target)) return;
      get().checkpoint();
      setDocument(
        nodes,
        edges.map((e) => (e.id === edgeId ? { ...e, source, target } : e)),
      );
    },

    setText: (id, text) =>
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, text } } : n)) }),

    setShape: (shape) => {
      const { nodes, edges } = get();
      if (!nodes.some((n) => n.selected && shapeOf(n) !== shape)) return;
      get().checkpoint();
      setDocument(
        nodes.map((n) => (n.selected && shapeOf(n) !== shape ? { ...n, data: { ...n.data, shape } } : n)),
        edges,
      );
    },

    startEditing: (id, replaceWith) => {
      get().beginAction();
      if (replaceWith !== undefined) get().setText(id, replaceWith);
      get().selectOnly(id);
      set({ editingId: id, caretAtEnd: replaceWith !== undefined });
    },

    stopEditing: () => {
      if (get().editingId === null) return;
      set({ editingId: null });
      get().endAction();
    },

    selectAll: () =>
      set({
        nodes: get().nodes.map((n) => ({ ...n, selected: true })),
        edges: get().edges.map((e) => ({ ...e, selected: true })),
      }),

    clearSelection: () =>
      set({
        nodes: get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      }),

    selectOnly: (id) =>
      set({
        nodes: get().nodes.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })),
        edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      }),

    deleteSelected: () => {
      const { nodes, edges } = get();
      const removed = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
      const keepEdge = (e: FlowEdge) => !e.selected && !removed.has(e.source) && !removed.has(e.target);
      if (removed.size === 0 && edges.every(keepEdge)) return;
      get().checkpoint();
      set({ nodes: nodes.filter((n) => !removed.has(n.id)), edges: edges.filter(keepEdge) });
    },

    copySelected: () => {
      const { nodes, edges } = get();
      const selected = nodes.filter((n) => n.selected);
      if (selected.length === 0) return;
      const ids = new Set(selected.map((n) => n.id));
      set({
        clipboard: cleanSnapshot({
          nodes: selected,
          edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
        }),
        pasteCount: 0,
      });
    },

    paste: () => {
      const { clipboard, pasteCount, nodes, edges } = get();
      if (!clipboard || clipboard.nodes.length === 0) return;
      get().checkpoint();
      const offset = PASTE_OFFSET * (pasteCount + 1);
      const idMap = new Map(clipboard.nodes.map((n) => [n.id, newId()]));
      const pastedNodes: BoxNode[] = clipboard.nodes.map((n) => ({
        ...n,
        id: idMap.get(n.id)!,
        position: { x: n.position.x + offset, y: n.position.y + offset },
        data: { ...n.data },
        selected: true,
      }));
      const pastedEdges: FlowEdge[] = clipboard.edges.map((e) => ({
        ...makeEdge(idMap.get(e.source)!, idMap.get(e.target)!),
        selected: true,
      }));
      setDocument(
        [...nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...pastedNodes],
        [...edges.map((e) => (e.selected ? { ...e, selected: false } : e)), ...pastedEdges],
      );
      set({ pasteCount: pasteCount + 1 });
    },

    duplicateSelected: () => {
      // Duplicate without disturbing what's on the clipboard.
      const { clipboard, pasteCount } = get();
      get().copySelected();
      get().paste();
      set({ clipboard, pasteCount });
    },

    checkpoint: () => pushPast(snapshot()),

    beginAction: () => set({ pending: snapshot() }),

    endAction: () => {
      const { pending } = get();
      if (!pending) return;
      set({ pending: null });
      if (!sameContent(pending, snapshot())) pushPast(pending);
    },

    undo: () => {
      const { past, future } = get();
      const previous = past[past.length - 1];
      if (!previous) return;
      set({ past: past.slice(0, -1), future: [snapshot(), ...future], editingId: null, pending: null });
      setDocument(previous.nodes, previous.edges);
    },

    redo: () => {
      const { past, future } = get();
      const next = future[0];
      if (!next) return;
      set({ past: [...past, snapshot()], future: future.slice(1), editingId: null, pending: null });
      setDocument(next.nodes, next.edges);
    },
  };
});
