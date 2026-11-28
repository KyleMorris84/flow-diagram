import { useReactFlow } from '@xyflow/react';
import { useDiagram } from '../store/diagramStore';

export const BOX_DRAG_TYPE = 'application/x-flow-box';

export default function Toolbar() {
  const { screenToFlowPosition } = useReactFlow();
  const addBox = useDiagram((s) => s.addBox);
  const undo = useDiagram((s) => s.undo);
  const redo = useDiagram((s) => s.redo);
  const canUndo = useDiagram((s) => s.past.length > 0);
  const canRedo = useDiagram((s) => s.future.length > 0);

  const addAtCentre = () => {
    addBox(screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }));
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Diagram tools">
      <button
        type="button"
        className="tool tool-primary"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(BOX_DRAG_TYPE, 'box');
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={addAtCentre}
        title="Add box (click, or drag onto the canvas)"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="3" y="5" width="14" height="10" rx="2.5" />
        </svg>
        <span>Box</span>
      </button>
      <div className="toolbar-divider" />
      <button type="button" className="tool" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M7.5 5 3.5 9l4 4" />
          <path d="M4 9h8a4.5 4.5 0 0 1 0 9h-2" />
        </svg>
      </button>
      <button type="button" className="tool" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m12.5 5 4 4-4 4" />
          <path d="M16 9H8a4.5 4.5 0 0 0 0 9h2" />
        </svg>
      </button>
    </div>
  );
}
