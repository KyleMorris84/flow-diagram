import type { BoxNode, FlowEdge } from '../store/diagramStore';

export interface FixtureOptions {
  /** Number of boxes, laid out 15 to a row. */
  boxes: number;
  /** Pin the target end of every nth arrow (pinned ends make side choice route several ways). 0 = none. */
  pinnedEvery?: number;
  /** Give boxes a measured size, as React Flow would after rendering (for store-only tests). */
  measured?: boolean;
}

const COLUMNS = 15;

/**
 * A large, realistic diagram for performance tests: a grid of boxes, each
 * linked to the next, plus a cross-link down to the row below from every third
 * box. 150 boxes gives about 200 arrows.
 */
export function buildFixture({ boxes, pinnedEvery = 0, measured = false }: FixtureOptions): { nodes: BoxNode[]; edges: FlowEdge[] } {
  const nodes: BoxNode[] = [];
  for (let i = 0; i < boxes; i++) {
    nodes.push({
      id: `n${i}`,
      type: 'box',
      position: { x: (i % COLUMNS) * 220, y: Math.floor(i / COLUMNS) * 140 },
      data: { text: `Box ${i}` },
      ...(measured ? { measured: { width: 120, height: 48 } } : {}),
    });
  }
  const edges: FlowEdge[] = [];
  for (let i = 0; i < boxes - 1; i++) {
    const pinned = pinnedEvery > 0 && i % pinnedEvery === 0;
    edges.push({
      id: `e${i}`,
      type: 'orthogonal',
      source: `n${i}`,
      target: `n${i + 1}`,
      ...(pinned ? { data: { targetSide: 'top' as const } } : {}),
    });
    if (i + COLUMNS < boxes && i % 3 === 0) {
      edges.push({ id: `x${i}`, type: 'orthogonal', source: `n${i}`, target: `n${i + COLUMNS}` });
    }
  }
  return { nodes, edges };
}
