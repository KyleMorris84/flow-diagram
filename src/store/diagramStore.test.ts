import { beforeEach, describe, expect, it } from 'vitest';
import { useDiagram, type BoxNode } from './diagramStore';

const initialState = useDiagram.getState();
const s = () => useDiagram.getState();

/** Adds a box and "measures" it, as React Flow would after rendering. */
function addMeasuredBox(x: number, y: number, text = 'Box'): string {
  const id = s().addBox({ x, y });
  s().setText(id, text);
  s().stopEditing();
  useDiagram.setState({
    nodes: s().nodes.map((n): BoxNode => (n.id === id ? { ...n, measured: { width: 120, height: 48 } } : n)),
  });
  return id;
}

beforeEach(() => {
  useDiagram.setState(initialState, true);
});

describe('history', () => {
  it('creating a box and typing its text is a single undo step', () => {
    addMeasuredBox(0, 0, 'Hello');
    expect(s().past).toHaveLength(1);
    s().undo();
    expect(s().nodes).toHaveLength(0);
    s().redo();
    expect(s().nodes[0].data.text).toBe('Hello');
  });

  it('an edit session that changes nothing records no undo step', () => {
    const id = addMeasuredBox(0, 0);
    const before = s().past.length;
    s().startEditing(id);
    s().stopEditing();
    expect(s().past).toHaveLength(before);
  });

  it('a new change clears the redo stack', () => {
    addMeasuredBox(0, 0);
    s().undo();
    expect(s().future).toHaveLength(1);
    addMeasuredBox(200, 0);
    expect(s().future).toHaveLength(0);
  });
});

describe('connections', () => {
  it('rejects self-loops and duplicate arrows', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, a);
    s().connect(a, b);
    s().connect(a, b);
    expect(s().edges).toHaveLength(1);
  });

  it('anchors arrows to the facing sides, and re-anchors when a box moves', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    expect(s().edges[0]).toMatchObject({ sourceHandle: 's-right', targetHandle: 't-left' });

    s().onNodesChange([{ type: 'position', id: b, position: { x: 0, y: 300 }, dragging: false }]);
    expect(s().edges[0]).toMatchObject({ sourceHandle: 's-bottom', targetHandle: 't-top' });
  });

  it('deleting a box removes its arrows', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    s().selectOnly(a);
    s().deleteSelected();
    expect(s().edges).toHaveLength(0);
  });

  it('quick-create adds a connected box one gap away', () => {
    const a = addMeasuredBox(0, 0);
    const b = s().quickCreate(a, 'right')!;
    const nodeA = s().nodes.find((n) => n.id === a)!;
    const nodeB = s().nodes.find((n) => n.id === b)!;
    expect(nodeB.position.x - (nodeA.position.x + 120)).toBe(80);
    expect(s().edges).toEqual([expect.objectContaining({ source: a, target: b })]);
  });
});

describe('clipboard', () => {
  it('pastes copies with increasing offsets and keeps internal arrows', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    s().selectAll();
    s().copySelected();
    s().paste();
    s().paste();
    expect(s().nodes).toHaveLength(6);
    expect(s().edges).toHaveLength(3);
    const xs = s().nodes.filter((n) => n.data.text === 'Box').map((n) => n.position.x);
    const origin = s().nodes[0].position.x;
    expect(xs).toContain(origin + 24);
    expect(xs).toContain(origin + 48);
  });

  it('duplicate leaves the clipboard untouched', () => {
    addMeasuredBox(0, 0);
    s().duplicateSelected();
    expect(s().nodes).toHaveLength(2);
    expect(s().clipboard).toBeNull();
  });
});

describe('resizing', () => {
  it('stores the resized size in data instead of fixing the node height', () => {
    const a = addMeasuredBox(0, 0);
    s().onNodesChange([
      { type: 'dimensions', id: a, resizing: true, setAttributes: true, dimensions: { width: 220, height: 90 } },
    ]);
    const node = s().nodes[0];
    expect(node.data).toMatchObject({ fixedWidth: 220, minHeight: 90 });
    expect(node.width).toBeUndefined();
    expect(node.height).toBeUndefined();
  });
});

describe('centring', () => {
  it('grows around the centre when content changes the size (typing, changing shape)', () => {
    const a = addMeasuredBox(0, 0);
    const before = s().nodes[0].position;
    s().onNodesChange([{ type: 'dimensions', id: a, dimensions: { width: 200, height: 64 } }]);
    expect(s().nodes[0].position).toEqual({ x: before.x - 40, y: before.y - 8 });
  });

  it('does not re-centre during a manual resize', () => {
    const a = addMeasuredBox(0, 0);
    const before = s().nodes[0].position;
    s().onNodesChange([
      { type: 'dimensions', id: a, resizing: true, setAttributes: true, dimensions: { width: 200, height: 64 } },
    ]);
    expect(s().nodes[0].position).toEqual(before);
  });
});
