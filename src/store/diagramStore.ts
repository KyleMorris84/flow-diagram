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
import { handleId, normalizeOffset, parseHandleId } from '../geometry/ports';
import { routeOrthogonal, sidePoint } from '../geometry/routing';
import { QUICK_CREATE_SHAPE, SHAPES, type ShapeType } from '../geometry/shapes';
import { snapRect } from '../geometry/snap';
import type { SpacingMarker } from '../geometry/spacing';
import { rectsOverlap, SIDES, type Point, type Rect, type Side } from '../geometry/types';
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
export type EdgeData = {
  /** Set when the user re-routed this end onto a specific side: it stays there. */
  sourceSide?: Side;
  targetSide?: Side;
  /** Where along a pinned side (0–1 from its top/left end). Missing means the middle. */
  sourceOffset?: number;
  targetOffset?: number;
  label?: string;
  /**
   * Where the user dragged the label: `labelT` is how far along the arrow it
   * hangs (0–1, by length), and `labelOffset` is from that point to the
   * label's centre. Older diagrams have only an offset, from the default spot.
   */
  labelT?: number;
  labelOffset?: Point;
  /** Arrowheads at both ends. */
  doubleHeaded?: boolean;
};
export type FlowEdge = Edge<EdgeData, 'orthogonal'>;
export type EdgeEnd = 'source' | 'target';

export interface Snapshot {
  nodes: BoxNode[];
  edges: FlowEdge[];
}

interface DiagramState extends Snapshot {
  editingId: string | null;
  /** The arrow whose label is being edited. */
  editingEdgeId: string | null;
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
  /** The "Export as image" dialog is showing. */
  exportOpen: boolean;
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
  setExportOpen: (open: boolean) => void;
  clearGuides: () => void;

  addBox: (center: XYPosition, shape?: ShapeType) => string;
  /** Adds a connected node next to `sourceId`. `shape` overrides the default rule. */
  quickCreate: (sourceId: string, side: Side, shape?: ShapeType) => string | null;
  /** Adds an arrow. Sides given in `pins` lock those ends; otherwise they're automatic. */
  connect: (
    source: string,
    target: string,
    pins?: Pick<EdgeData, 'sourceSide' | 'targetSide' | 'sourceOffset' | 'targetOffset'>,
  ) => void;
  /**
   * Moves one end of an arrow to `nodeId`. `pin` locks that end to a side;
   * null makes it automatic again.
   */
  reconnect: (edgeId: string, end: EdgeEnd, nodeId: string, pin: Side | null, offset?: number) => void;
  /** Makes both ends of an arrow automatic again. */
  resetConnectionPoints: (edgeId: string) => void;
  /** Switches an arrow between one arrowhead and two. */
  toggleDoubleHeaded: (edgeId: string) => void;
  startEditingLabel: (edgeId: string, replaceWith?: string) => void;
  stopEditingLabel: () => void;
  setEdgeLabel: (edgeId: string, text: string) => void;
  /** Places a dragged label `t` of the way along its arrow, its centre `offset` from there. */
  setLabelPosition: (edgeId: string, t: number, offset: Point) => void;
  selectEdgeOnly: (edgeId: string) => void;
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

/**
 * Lookups derived from the node / edge arrays, built once per array and shared
 * by every caller. The store replaces an array whenever anything in it
 * changes, so caching on the array itself can never go stale. Components use
 * these in selectors so each one does O(1) work per store update, not a scan.
 */
function cachedBy<K extends object, V>(build: (key: K) => V): (key: K) => V {
  const cache = new WeakMap<K, V>();
  return (key) => {
    let value = cache.get(key);
    if (value === undefined) cache.set(key, (value = build(key)));
    return value;
  };
}

/** Nodes by id. */
export const nodeIndex = cachedBy((nodes: BoxNode[]) => new Map(nodes.map((n) => [n.id, n])));

/** For each node, the points arrows are pinned to on it, as `side@offset` (offset blank for the middle). */
export const pinnedPortsIndex = cachedBy((edges: FlowEdge[]) => {
  const index = new Map<string, string[]>();
  const add = (id: string, key: string) => (index.get(id) ?? index.set(id, []).get(id)!).push(key);
  for (const e of edges) {
    if (e.data?.sourceSide) add(e.source, `${e.data.sourceSide}@${e.data.sourceOffset ?? ''}`);
    if (e.data?.targetSide) add(e.target, `${e.data.targetSide}@${e.data.targetOffset ?? ''}`);
  }
  return index;
});

/**
 * Which side an automatic end should use when the other end is pinned: the one
 * giving the cleanest route (shortest, fewest bends).
 */
function bestSideAgainst(
  free: Rect,
  pinned: Rect,
  pinnedSide: Side,
  pinnedOffset: number | undefined,
  freeIsSource: boolean,
  preferred: Side,
): Side {
  let best = { side: preferred, cost: Infinity };
  const pinnedEnd = { rect: pinned, side: pinnedSide, point: sidePoint(pinned, pinnedSide, pinnedOffset) };
  for (const side of [preferred, ...SIDES.filter((s) => s !== preferred)]) {
    const freeEnd = { rect: free, side, point: sidePoint(free, side) };
    const { cost } = freeIsSource ? routeOrthogonal(freeEnd, pinnedEnd) : routeOrthogonal(pinnedEnd, freeEnd);
    if (cost < best.cost - 0.5) best = { side, cost };
  }
  return best.side;
}

/**
 * Decides which side of its shapes each arrow attaches to. Pinned ends stay
 * where the user put them; automatic ends face the other shape (or, opposite a
 * pinned end, take whichever side routes most cleanly).
 */
export function anchorSides(edge: FlowEdge, sourceRect: Rect, targetRect: Rect): { source: Side; target: Side } {
  const facing = pickSides(sourceRect, targetRect);
  const pinnedSource = edge.data?.sourceSide;
  const pinnedTarget = edge.data?.targetSide;
  if (pinnedSource && pinnedTarget) return { source: pinnedSource, target: pinnedTarget };
  if (pinnedSource) {
    return { source: pinnedSource, target: bestSideAgainst(targetRect, sourceRect, pinnedSource, edge.data?.sourceOffset, false, facing.target) };
  }
  if (pinnedTarget) {
    return { source: bestSideAgainst(sourceRect, targetRect, pinnedTarget, edge.data?.targetOffset, true, facing.source), target: pinnedTarget };
  }
  return facing;
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

interface Anchors {
  sourceRect: Rect;
  targetRect: Rect;
  sourceHandle: string;
  targetHandle: string;
}

/**
 * The last anchors worked out for each edge, and the boxes they were worked
 * out for. Choosing a side can mean routing the arrow several ways, so it's
 * only redone when the edge itself (a new object) or one of its boxes changes.
 */
const anchorCache = new WeakMap<FlowEdge, Anchors>();

function anchorsFor(edge: FlowEdge, sourceRect: Rect, targetRect: Rect): Anchors {
  const cached = anchorCache.get(edge);
  if (cached && sameRect(cached.sourceRect, sourceRect) && sameRect(cached.targetRect, targetRect)) return cached;
  const sides = anchorSides(edge, sourceRect, targetRect);
  const anchors = {
    sourceRect,
    targetRect,
    sourceHandle: handleId('s', sides.source, edge.data?.sourceSide ? edge.data.sourceOffset : undefined),
    targetHandle: handleId('t', sides.target, edge.data?.targetSide ? edge.data.targetOffset : undefined),
  };
  anchorCache.set(edge, anchors);
  return anchors;
}

/** Points every edge's handles at the sides chosen by anchorSides (and, for pinned ends, the exact port). */
function withAnchors(edges: FlowEdge[], nodes: BoxNode[]): FlowEdge[] {
  const byId = nodeIndex(nodes);
  let changed = false;
  const next = edges.map((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) return edge;
    const anchors = anchorsFor(edge, nodeRect(source), nodeRect(target));
    if (edge.sourceHandle === anchors.sourceHandle && edge.targetHandle === anchors.targetHandle) return edge;
    changed = true;
    const updated = { ...edge, sourceHandle: anchors.sourceHandle, targetHandle: anchors.targetHandle };
    anchorCache.set(updated, anchors); // only the handles changed, so the anchors still hold
    return updated;
  });
  return changed ? next : edges;
}

function makeEdge(source: string, target: string, data?: EdgeData): FlowEdge {
  return { id: `e-${newId()}`, type: 'orthogonal', source, target, ...(data ? { data: { ...data } } : {}) };
}

/** Drops empty fields so stored edges stay tidy; undefined if nothing is left. */
function cleanEdgeData(data: EdgeData | undefined): EdgeData | undefined {
  const out = Object.fromEntries(Object.entries(data ?? {}).filter(([, v]) => v !== undefined && v !== '')) as EdgeData;
  return Object.keys(out).length ? out : undefined;
}

/** Returns the edge with `data` replaced (or removed when empty). */
function withEdgeData(edge: FlowEdge, data: EdgeData | undefined): FlowEdge {
  const { data: _old, ...rest } = edge;
  const cleaned = cleanEdgeData(data);
  return cleaned ? { ...rest, data: cleaned } : rest;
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

/** Sides of a node that arrows currently attach to. */
function attachedSides(id: string, edges: FlowEdge[]): Set<Side> {
  const sides = new Set<Side>();
  for (const e of edges) {
    const source = e.source === id && parseHandleId(e.sourceHandle);
    const target = e.target === id && parseHandleId(e.targetHandle);
    if (source) sides.add(source.side);
    if (target) sides.add(target.side);
  }
  return sides;
}

/**
 * How far to move a node whose content changed its size. On each axis it grows
 * away from the side its arrows attach to (so a box added to the right of
 * another grows rightwards, keeping the gap), or around its centre if arrows
 * attach on both or neither side, keeping it lined up with its neighbours.
 */
export function growthShift(
  id: string,
  edges: FlowEdge[],
  prev: { width: number; height: number },
  next: { width: number; height: number },
): Point {
  const sides = attachedSides(id, edges);
  const axis = (delta: number, start: Side, end: Side) => {
    if (sides.has(start) && !sides.has(end)) return 0; // keep the start edge put
    if (sides.has(end) && !sides.has(start)) return delta; // keep the end edge put
    return delta / 2; // centre
  };
  return {
    x: axis(next.width - prev.width, 'left', 'right'),
    y: axis(next.height - prev.height, 'top', 'bottom'),
  };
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
    editingEdgeId: null,
    caretAtEnd: false,
    guides: [],
    spacings: [],
    zoom: 1,
    snapDisabled: false,
    hoveredId: null,
    isDragging: false,
    exportOpen: false,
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
        // Size changed by its content (typing, changing shape): see growthShift.
        // Manual resizes (resizing: true) are anchored by the handle instead.
        if (change.type === 'dimensions' && !change.resizing && change.dimensions) {
          const prev = nodes.find((n) => n.id === change.id)?.measured;
          if (prev?.width && prev?.height) {
            const shift = growthShift(change.id, edges, { width: prev.width, height: prev.height }, change.dimensions);
            if (shift.x || shift.y) positionShifts.set(change.id, shift);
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
    setExportOpen: (exportOpen) => set({ exportOpen }),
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

    quickCreate: (sourceId, side, chosenShape) => {
      const { nodes, edges } = get();
      const source = nodes.find((n) => n.id === sourceId);
      if (!source) return null;
      get().beginAction();
      const sourceRect = nodeRect(source);
      const shape = chosenShape ?? QUICK_CREATE_SHAPE;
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

    connect: (source, target, pins) => {
      const { edges, nodes } = get();
      if (source === target) return;
      if (edges.some((e) => e.source === source && e.target === target)) return;
      get().checkpoint();
      const data = pins && {
        ...pins,
        sourceOffset: pins.sourceSide ? normalizeOffset(pins.sourceOffset) : undefined,
        targetOffset: pins.targetSide ? normalizeOffset(pins.targetOffset) : undefined,
      };
      setDocument(nodes, [...edges, makeEdge(source, target, cleanEdgeData(data))]);
    },

    reconnect: (edgeId, end, nodeId, pin, offset) => {
      const { edges, nodes } = get();
      const edge = edges.find((e) => e.id === edgeId);
      if (!edge) return;
      const source = end === 'source' ? nodeId : edge.source;
      const target = end === 'target' ? nodeId : edge.target;
      if (source === target) return;
      if (edges.some((e) => e.id !== edgeId && e.source === source && e.target === target)) return;
      const sideKey = end === 'source' ? 'sourceSide' : 'targetSide';
      const offsetKey = end === 'source' ? 'sourceOffset' : 'targetOffset';
      const next = withEdgeData(
        { ...edge, source, target },
        { ...edge.data, [sideKey]: pin ?? undefined, [offsetKey]: pin ? normalizeOffset(offset) : undefined },
      );
      if (JSON.stringify(next) === JSON.stringify(edge)) return;
      get().checkpoint();
      setDocument(nodes, edges.map((e) => (e.id === edgeId ? next : e)));
    },

    toggleDoubleHeaded: (edgeId) => {
      const { edges } = get();
      if (!edges.some((e) => e.id === edgeId)) return;
      get().checkpoint();
      set({
        edges: edges.map((e) =>
          e.id === edgeId ? withEdgeData(e, { ...e.data, doubleHeaded: e.data?.doubleHeaded ? undefined : true }) : e,
        ),
      });
    },

    resetConnectionPoints: (edgeId) => {
      const { edges, nodes } = get();
      const edge = edges.find((e) => e.id === edgeId);
      if (!edge?.data?.sourceSide && !edge?.data?.targetSide) return;
      get().checkpoint();
      setDocument(
        nodes,
        edges.map((e) => (e.id === edgeId ? withEdgeData(e, {
                ...e.data,
                sourceSide: undefined,
                targetSide: undefined,
                sourceOffset: undefined,
                targetOffset: undefined,
              }) : e)),
      );
    },

    startEditingLabel: (edgeId, replaceWith) => {
      get().beginAction();
      if (replaceWith !== undefined) get().setEdgeLabel(edgeId, replaceWith);
      get().selectEdgeOnly(edgeId);
      set({ editingEdgeId: edgeId, caretAtEnd: replaceWith !== undefined });
    },

    stopEditingLabel: () => {
      const { editingEdgeId } = get();
      if (editingEdgeId === null) return;
      // An emptied label is removed, along with any position it had been dragged to.
      const edge = get().edges.find((e) => e.id === editingEdgeId);
      if (edge && !edge.data?.label?.trim()) {
        set({
          edges: get().edges.map((e) =>
            e.id === editingEdgeId ? withEdgeData(e, { ...e.data, label: undefined, labelT: undefined, labelOffset: undefined }) : e,
          ),
        });
      }
      set({ editingEdgeId: null });
      get().endAction();
    },

    setEdgeLabel: (edgeId, label) =>
      set({ edges: get().edges.map((e) => (e.id === edgeId ? { ...e, data: { ...e.data, label } } : e)) }),

    setLabelPosition: (edgeId, labelT, labelOffset) =>
      set({ edges: get().edges.map((e) => (e.id === edgeId ? { ...e, data: { ...e.data, labelT, labelOffset } } : e)) }),

    selectEdgeOnly: (edgeId) =>
      set({
        nodes: get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        edges: get().edges.map((e) => (e.selected === (e.id === edgeId) ? e : { ...e, selected: e.id === edgeId })),
      }),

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
        ...makeEdge(idMap.get(e.source)!, idMap.get(e.target)!, e.data),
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
      set({ past: past.slice(0, -1), future: [snapshot(), ...future], editingId: null, editingEdgeId: null, pending: null });
      setDocument(previous.nodes, previous.edges);
    },

    redo: () => {
      const { past, future } = get();
      const next = future[0];
      if (!next) return;
      set({ past: [...past, snapshot()], future: future.slice(1), editingId: null, editingEdgeId: null, pending: null });
      setDocument(next.nodes, next.edges);
    },
  };
});
