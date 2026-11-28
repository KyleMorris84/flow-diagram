import { useReactFlow } from '@xyflow/react';
import { SHAPE_ORDER, SHAPES, type ShapeType } from '../geometry/shapes';
import { useDiagram } from '../store/diagramStore';
import ShapeIcon from './ShapeIcon';

export const SHAPE_DRAG_TYPE = 'application/x-flow-shape';

/** Where the palette puts dividers: flowchart · general · notes. */
const GROUP_ENDS = new Set<ShapeType>(['io', 'document']);

export default function Toolbar() {
  const { screenToFlowPosition } = useReactFlow();
  const addBox = useDiagram((s) => s.addBox);
  const undo = useDiagram((s) => s.undo);
  const redo = useDiagram((s) => s.redo);
  const canUndo = useDiagram((s) => s.past.length > 0);
  const canRedo = useDiagram((s) => s.future.length > 0);
  const hasNodes = useDiagram((s) => s.nodes.length > 0);
  const setExportOpen = useDiagram((s) => s.setExportOpen);

  const addAtCentre = (shape: ShapeType) => {
    addBox(screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }), shape);
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="Diagram tools">
      {SHAPE_ORDER.map((shape) => (
        <span key={shape} className="toolbar-group-item">
          <button
            type="button"
            className="tool tool-shape"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(SHAPE_DRAG_TYPE, shape);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => addAtCentre(shape)}
            title={`${SHAPES[shape].label} (click, or drag onto the canvas)`}
            aria-label={`Add ${SHAPES[shape].label}`}
          >
            <ShapeIcon shape={shape} />
          </button>
          {GROUP_ENDS.has(shape) && <span className="toolbar-divider" />}
        </span>
      ))}
      <span className="toolbar-divider" />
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
      <span className="toolbar-divider" />
      <button
        type="button"
        className="tool"
        onClick={() => setExportOpen(true)}
        disabled={!hasNodes}
        title="Export as image (Ctrl+Shift+E)"
        aria-label="Export as image"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 3v9" />
          <path d="m6.5 8.5 3.5 3.5 3.5-3.5" />
          <path d="M4 13v2.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V13" />
        </svg>
      </button>
    </div>
  );
}
