import { Handle, NodeResizer, Position, useConnection, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { handleInsets, SHAPES, shapeLayout, shapeOutline, type ShapeType } from '../../geometry/shapes';
import { SIDES, type Side } from '../../geometry/types';
import { useDiagram, type BoxNode as BoxNodeType } from '../../store/diagramStore';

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

function BoxNode({ id, data, selected, dragging }: NodeProps<BoxNodeType>) {
  const editing = useDiagram((s) => s.editingId === id);
  const startEditing = useDiagram((s) => s.startEditing);
  const beginAction = useDiagram((s) => s.beginAction);
  const endAction = useDiagram((s) => s.endAction);
  const isDropTarget = useConnection((c) => c.inProgress && c.fromNode.id !== id);
  const updateNodeInternals = useUpdateNodeInternals();

  const shape = data.shape ?? 'process';
  const spec = SHAPES[shape];
  const [textEl, setTextEl] = useState<HTMLElement | null>(null);
  const textSize = useElementSize(textEl);
  const layout = shapeLayout(shape, textSize, data);
  const [top, right, bottom, left] = spec.insets;
  const insets = handleInsets(shape, layout.width, layout.height);

  // Re-measure connection points whenever the box changes size or shape, otherwise
  // React Flow can keep stale positions and arrows attach off-centre.
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, shape, layout.width, layout.height, editing, updateNodeInternals]);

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

  const handleStyle = (side: Side): CSSProperties | undefined =>
    insets[side] ? { [side]: insets[side] } : undefined;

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
      {SIDES.map((side) => (
        <Handle
          key={`t-${side}`}
          id={`t-${side}`}
          type="target"
          position={POSITION[side]}
          className="handle-target"
          style={handleStyle(side)}
          isConnectableStart={false}
        />
      ))}
      {SIDES.map((side) => (
        <Handle
          key={`s-${side}`}
          id={`s-${side}`}
          type="source"
          position={POSITION[side]}
          className="handle"
          style={handleStyle(side)}
        />
      ))}

      {editing ? (
        <TextEditor id={id} measureRef={setTextEl} maxWidth={layout.textMaxWidth} />
      ) : (
        <div ref={setTextEl} className="box-text" style={{ maxWidth: layout.textMaxWidth }}>
          {data.text}
        </div>
      )}

    </div>
  );
}

interface TextEditorProps {
  id: string;
  measureRef: (el: HTMLElement | null) => void;
  maxWidth: number;
}

function TextEditor({ id, measureRef, maxWidth }: TextEditorProps) {
  const ref = useRef<HTMLDivElement>(null);
  const setText = useDiagram((s) => s.setText);
  const stopEditing = useDiagram((s) => s.stopEditing);
  const caretAtEnd = useDiagram((s) => s.caretAtEnd);
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el;
      measureRef(el);
    },
    [measureRef],
  );

  // Uncontrolled after mount so React never moves the caret while typing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Read from the store, not props: React Flow hands nodes their data a render late,
    // which would miss a key typed to start editing.
    el.innerText = useDiagram.getState().nodes.find((n) => n.id === id)?.data.text ?? '';

    const focus = () => {
      el.focus();
      if (document.activeElement !== el) return false;
      const range = document.createRange();
      range.selectNodeContents(el);
      // Typing on a selected box puts the caret after the typed key; otherwise
      // select everything so typing replaces the text.
      if (caretAtEnd) range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return true;
    };

    // React Flow keeps brand-new nodes hidden until it has measured them, and
    // hidden elements can't take focus, so retry for a few frames.
    let frame = 0;
    let attempts = 0;
    const retry = () => {
      if (focus() || ++attempts > 10) return;
      frame = requestAnimationFrame(retry);
    };
    retry();
    return () => cancelAnimationFrame(frame);
    // Runs once per edit session: `caretAtEnd` is only needed at the start.
  }, []);

  return (
    <div
      ref={setRefs}
      className="box-text box-editor nodrag nopan nowheel"
      style={{ maxWidth }}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Box text"
      onInput={(e) => setText(id, e.currentTarget.innerText.replace(/\n$/, ''))}
      onBlur={stopEditing}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export default memo(BoxNode);
