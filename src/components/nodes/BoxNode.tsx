import { Handle, NodeResizer, Position, useConnection, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { memo, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { handleId, normalizeOffset, portOffsets, portPoint } from '../../geometry/ports';
import { SHAPES, shapeLayout, shapeOutline, type ShapeType } from '../../geometry/shapes';
import { SIDES, type Side } from '../../geometry/types';
import { useDiagram, type BoxNode as BoxNodeType } from '../../store/diagramStore';
import InlineEditor from '../InlineEditor';

const POSITION: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

/** Tracks an element's layout size (unaffected by canvas zoom). */
function useElementSize(el: HTMLElement | null) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = (width: number, height: number) =>
      setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
    measure(el.offsetWidth, el.offsetHeight);
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize?.[0];
      if (box) measure(Math.ceil(box.inlineSize), Math.ceil(box.blockSize));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return size;
}

export function ShapeOutline({ shape, width, height }: { shape: ShapeType; width: number; height: number }) {
  const outline = shapeOutline(shape, width, height);
  if (!outline) return null;
  return (
    <svg className="shape-outline" width={width} height={height} aria-hidden="true">
      <path className="shape-body" d={outline.body} />
      {outline.detail && <path className="shape-detail" d={outline.detail} />}
    </svg>
  );
}

interface PortHandle {
  side: Side;
  offset?: number;
  style: CSSProperties;
}

/**
 * The connection points to render: evenly spaced along each side (more on
 * bigger shapes), plus any spot an arrow is pinned to that isn't one of them
 * (so a pinned arrow never loses its handle when its shape shrinks).
 */
function portHandles(shape: ShapeType, w: number, h: number, pinned: string[]): PortHandle[] {
  const seen = new Set<string>();
  const out: PortHandle[] = [];
  const add = (side: Side, rawOffset: number | undefined) => {
    const offset = normalizeOffset(rawOffset);
    const key = handleId('s', side, offset);
    if (seen.has(key)) return;
    seen.add(key);
    const p = portPoint(shape, w, h, side, offset ?? 0.5);
    // React Flow centres each handle on its side's edge; move it onto the outline.
    const style: CSSProperties =
      side === 'top'
        ? { left: p.x, top: p.y }
        : side === 'bottom'
          ? { left: p.x, bottom: h - p.y }
          : side === 'left'
            ? { top: p.y, left: p.x }
            : { top: p.y, right: w - p.x };
    out.push({ side, offset, style });
  };
  for (const side of SIDES) {
    for (const offset of portOffsets(shape, side === 'top' || side === 'bottom' ? w : h)) add(side, offset);
  }
  for (const key of pinned) {
    const [side, offset] = key.split('@');
    add(side as Side, offset ? Number(offset) : undefined);
  }
  return out;
}

function BoxNode({ id, data, selected, dragging }: NodeProps<BoxNodeType>) {
  const editing = useDiagram((s) => s.editingId === id);
  const startEditing = useDiagram((s) => s.startEditing);
  const setText = useDiagram((s) => s.setText);
  const stopEditing = useDiagram((s) => s.stopEditing);
  const beginAction = useDiagram((s) => s.beginAction);
  const endAction = useDiagram((s) => s.endAction);
  // Pinned arrow ends on this box, as `side@offset`.
  const pinned = useDiagram(
    useShallow((s) =>
      s.edges.flatMap((e) => {
        const keys: string[] = [];
        if (e.source === id && e.data?.sourceSide) keys.push(`${e.data.sourceSide}@${e.data.sourceOffset ?? ''}`);
        if (e.target === id && e.data?.targetSide) keys.push(`${e.data.targetSide}@${e.data.targetOffset ?? ''}`);
        return keys;
      }),
    ),
  );
  const isDropTarget = useConnection((c) => c.inProgress && c.fromNode.id !== id);
  const updateNodeInternals = useUpdateNodeInternals();

  const shape = data.shape ?? 'process';
  const spec = SHAPES[shape];
  const [textEl, setTextEl] = useState<HTMLElement | null>(null);
  const textSize = useElementSize(textEl);
  const layout = shapeLayout(shape, textSize, data);
  const [top, right, bottom, left] = spec.insets;
  const handles = useMemo(
    () => portHandles(shape, layout.width, layout.height, pinned),
    [shape, layout.width, layout.height, pinned],
  );
  const handleKey = handles.map((p) => handleId('s', p.side, p.offset)).join(' ');

  // Re-measure connection points whenever the box changes size or shape, otherwise
  // React Flow can keep stale positions and arrows attach off-centre.
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, shape, layout.width, layout.height, editing, handleKey, updateNodeInternals]);

  const classes = [
    'box',
    `shape-${shape}`,
    selected && 'is-selected',
    editing && 'is-editing',
    isDropTarget && 'is-drop-target',
    !data.text && !editing && 'is-empty',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={{ width: layout.width, height: layout.height, padding: `${top}px ${right}px ${bottom}px ${left}px` }}
      onDoubleClick={(e) => {
        if (editing) return;
        e.stopPropagation();
        startEditing(id);
      }}
    >
      <ShapeOutline shape={shape} width={layout.width} height={layout.height} />

      <NodeResizer
        isVisible={!!selected && !editing && !dragging}
        minWidth={spec.minWidth}
        minHeight={spec.minHeight}
        keepAspectRatio={spec.square}
        // Handle size follows the zoom gently in CSS instead (see --ctrl-scale).
        autoScale={false}
        lineClassName="resize-line"
        handleClassName="resize-handle"
        onResizeStart={beginAction}
        onResizeEnd={endAction}
      />

      {/* Invisible targets (edges end here); visible sources on top (drag to connect). */}
      {handles.map(({ side, offset, style }) => (
        <Handle
          key={handleId('t', side, offset)}
          id={handleId('t', side, offset)}
          type="target"
          position={POSITION[side]}
          className="handle-target"
          style={style}
          isConnectableStart={false}
        />
      ))}
      {handles.map(({ side, offset, style }) => (
        <Handle
          key={handleId('s', side, offset)}
          id={handleId('s', side, offset)}
          type="source"
          position={POSITION[side]}
          className="handle"
          style={style}
        />
      ))}

      {editing ? (
        <InlineEditor
          className="box-text box-editor"
          style={{ maxWidth: layout.textMaxWidth }}
          ariaLabel="Box text"
          measureRef={setTextEl}
          initialText={() => useDiagram.getState().nodes.find((n) => n.id === id)?.data.text ?? ''}
          onInput={(text) => setText(id, text)}
          onDone={stopEditing}
        />
      ) : (
        <div ref={setTextEl} className="box-text" style={{ maxWidth: layout.textMaxWidth }}>
          {data.text}
        </div>
      )}

    </div>
  );
}

export default memo(BoxNode);
