import { Handle, NodeResizer, Position, useConnection, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { SIDES, type Side } from '../../geometry/types';
import { MIN_HEIGHT, MIN_WIDTH, useDiagram, type BoxNode as BoxNodeType } from '../../store/diagramStore';

const POSITION: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

function BoxNode({ id, data, selected, dragging }: NodeProps<BoxNodeType>) {
  const editing = useDiagram((s) => s.editingId === id);
  const startEditing = useDiagram((s) => s.startEditing);
  const quickCreate = useDiagram((s) => s.quickCreate);
  const beginAction = useDiagram((s) => s.beginAction);
  const endAction = useDiagram((s) => s.endAction);
  const connecting = useConnection((c) => c.inProgress);
  const isDropTarget = useConnection((c) => c.inProgress && c.fromNode.id !== id);
  const updateNodeInternals = useUpdateNodeInternals();

  // Re-measure connection points whenever the box changes size, otherwise React Flow
  // can keep stale positions after a box shrinks and arrows attach off-centre.
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, data.text, data.fixedWidth, data.minHeight, editing, updateNodeInternals]);

  const classes = [
    'box',
    selected && 'is-selected',
    editing && 'is-editing',
    isDropTarget && 'is-drop-target',
    data.fixedWidth ? 'is-fixed' : 'is-auto',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={{ width: data.fixedWidth, minHeight: data.minHeight }}
      onDoubleClick={(e) => {
        if (editing) return;
        e.stopPropagation();
        startEditing(id);
      }}
    >
      <NodeResizer
        isVisible={!!selected && !editing && !dragging}
        minWidth={MIN_WIDTH}
        minHeight={MIN_HEIGHT}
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
          isConnectableStart={false}
        />
      ))}
      {SIDES.map((side) => (
        <Handle key={`s-${side}`} id={`s-${side}`} type="source" position={POSITION[side]} className="handle" />
      ))}

      {editing ? (
        <TextEditor id={id} />
      ) : (
        <div className="box-text">{data.text}</div>
      )}

      {!editing && !dragging && !connecting &&
        SIDES.map((side) => (
          <button
            key={side}
            type="button"
            className={`quick-add quick-add-${side} nodrag nopan`}
            aria-label={`Add connected box ${side}`}
            title="Add connected box"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              quickCreate(id, side);
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </button>
        ))}
    </div>
  );
}

function TextEditor({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const setText = useDiagram((s) => s.setText);
  const stopEditing = useDiagram((s) => s.stopEditing);
  const caretAtEnd = useDiagram((s) => s.caretAtEnd);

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
      ref={ref}
      className="box-text box-editor nodrag nopan nowheel"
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
