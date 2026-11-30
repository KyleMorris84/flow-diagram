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

describe('pinned connection points', () => {
  it('re-routing onto a connection point pins that end, and it stays put when shapes move', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().reconnect(edgeId, 'target', b, 'bottom');
    expect(s().edges[0]).toMatchObject({ data: { targetSide: 'bottom' }, targetHandle: 't-bottom' });

    // Move B far below A: an automatic end would switch to the top, but the pinned end stays.
    s().onNodesChange([{ type: 'position', id: b, position: { x: 0, y: 400 }, dragging: false }]);
    expect(s().edges[0].targetHandle).toBe('t-bottom');
  });

  it('an automatic end opposite a pinned end picks the cleanest side', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    // Pin the target to its top: the source should leave from a side that routes cleanly into it.
    s().reconnect(s().edges[0].id, 'target', b, 'top');
    expect(['s-right', 's-top']).toContain(s().edges[0].sourceHandle);
  });

  it('dropping on a shape body (no pin) makes the end automatic again', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().reconnect(edgeId, 'target', b, 'bottom');
    s().reconnect(edgeId, 'target', b, null);
    expect(s().edges[0].data).toBeUndefined();
    expect(s().edges[0].targetHandle).toBe('t-left');
  });

  it('reset clears both pins in one undo step', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().reconnect(edgeId, 'source', a, 'top');
    s().reconnect(edgeId, 'target', b, 'top');
    s().resetConnectionPoints(edgeId);
    expect(s().edges[0].data).toBeUndefined();
    s().undo();
    expect(s().edges[0].data).toEqual({ sourceSide: 'top', targetSide: 'top' });
  });

  it('pins an end to a point part-way along a side', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().reconnect(edgeId, 'target', b, 'top', 0.25);
    expect(s().edges[0]).toMatchObject({ data: { targetSide: 'top', targetOffset: 0.25 }, targetHandle: 't-top@0.25' });

    // Re-pinning to the middle drops the offset; unpinning drops both.
    s().reconnect(edgeId, 'target', b, 'top', 0.5);
    expect(s().edges[0].data).toEqual({ targetSide: 'top' });
    s().reconnect(edgeId, 'target', b, 'bottom', 0.75);
    s().reconnect(edgeId, 'target', b, null, 0.75);
    expect(s().edges[0].data).toBeUndefined();
  });

  it('new arrows keep the exact points they were drawn between', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(0, 300);
    s().connect(a, b, { sourceSide: 'bottom', sourceOffset: 0.75, targetSide: 'top', targetOffset: 0.25 });
    expect(s().edges[0]).toMatchObject({ sourceHandle: 's-bottom@0.75', targetHandle: 't-top@0.25' });
    s().resetConnectionPoints(s().edges[0].id);
    expect(s().edges[0].data).toBeUndefined();
    expect(s().edges[0]).toMatchObject({ sourceHandle: 's-bottom', targetHandle: 't-top' });
  });

  it('can move an arrow end to a different shape', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    const c = addMeasuredBox(400, 300);
    s().connect(a, b);
    s().reconnect(s().edges[0].id, 'target', c, null);
    expect(s().edges[0]).toMatchObject({ source: a, target: c });
  });
});

describe('arrow labels', () => {
  it('adds a label as one undo step, and removes it when emptied', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    const before = s().past.length;

    s().startEditingLabel(edgeId);
    s().setEdgeLabel(edgeId, 'Yes');
    s().stopEditingLabel();
    expect(s().edges[0].data?.label).toBe('Yes');
    expect(s().past.length).toBe(before + 1);

    s().setLabelPosition(edgeId, 0.3, { x: 10, y: -20 });
    s().startEditingLabel(edgeId);
    s().setEdgeLabel(edgeId, '   ');
    s().stopEditingLabel();
    expect(s().edges[0].data).toBeUndefined();
  });

  it('copies labels and pins when pasting', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().setEdgeLabel(edgeId, 'Next');
    s().reconnect(edgeId, 'target', b, 'top');
    s().selectAll();
    s().copySelected();
    s().paste();
    expect(s().edges[1].data).toEqual({ label: 'Next', targetSide: 'top' });
  });
});

describe('quick-create shape choice', () => {
  it('uses the chosen shape instead of the default rule', () => {
    const a = addMeasuredBox(0, 0);
    const id = s().quickCreate(a, 'right', 'database')!;
    expect(s().nodes.find((n) => n.id === id)?.data.shape).toBe('database');
  });
});

describe('growing with connected arrows', () => {
  it('grows away from the side its arrows attach to, centred on the other axis', () => {
    const a = addMeasuredBox(0, 0);
    const b = s().quickCreate(a, 'right')!;
    useDiagram.setState({
      nodes: s().nodes.map((n): BoxNode => (n.id === b ? { ...n, measured: { width: 120, height: 48 } } : n)),
    });
    const before = s().nodes.find((n) => n.id === b)!.position;
    s().onNodesChange([{ type: 'dimensions', id: b, dimensions: { width: 280, height: 68 } }]);
    const after = s().nodes.find((n) => n.id === b)!.position;
    expect(after.x).toBe(before.x); // left edge (facing the source) stays put
    expect(after.y).toBe(before.y - 10); // still centred vertically, so the arrow stays straight
  });
});

describe('double-headed arrows', () => {
  it('toggles on and off, one undo step each, and survives copy/paste', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b);
    const edgeId = s().edges[0].id;
    s().toggleDoubleHeaded(edgeId);
    expect(s().edges[0].data).toEqual({ doubleHeaded: true });

    s().selectAll();
    s().copySelected();
    s().paste();
    expect(s().edges[1].data).toEqual({ doubleHeaded: true });
    s().undo();

    s().toggleDoubleHeaded(edgeId);
    expect(s().edges[0].data).toBeUndefined();
    s().undo();
    expect(s().edges[0].data).toEqual({ doubleHeaded: true });
  });
});

describe('creating locked arrows', () => {
  it('connect can lock both ends', () => {
    const a = addMeasuredBox(0, 0);
    const b = addMeasuredBox(400, 0);
    s().connect(a, b, { sourceSide: 'bottom', targetSide: 'top' });
    expect(s().edges[0]).toMatchObject({ data: { sourceSide: 'bottom', targetSide: 'top' }, sourceHandle: 's-bottom', targetHandle: 't-top' });
  });
});
