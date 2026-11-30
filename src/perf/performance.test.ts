import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDiagram } from '../store/diagramStore';
import { buildFixture } from './fixture';

/*
 * Performance guards for the core logic, at the size of a large real diagram
 * (150 boxes, ~200 arrows).
 *
 * - "Work" tests count what a drag frame does. They're exact, so they never
 *   flake, and they catch the expensive kind of regression: per-frame work
 *   that grows with the whole diagram instead of with what changed.
 * - "Budget" tests time hot paths against limits several times above their
 *   current cost on a laptop, so they only fail on a real slowdown (or a very
 *   slow machine). If one fails, run it again before investigating.
 *
 * For in-browser numbers (rendering included), run `npm run perf`.
 */

// Count every route worked out, while still using the real router.
const routes = vi.hoisted(() => ({ count: 0 }));
vi.mock('../geometry/routing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../geometry/routing')>();
  return {
    ...actual,
    routeOrthogonal: (...args: Parameters<typeof actual.routeOrthogonal>) => {
      routes.count++;
      return actual.routeOrthogonal(...args);
    },
  };
});

const { routeOrthogonal, sidePoint } = await import('../geometry/routing');

const initialState = useDiagram.getState();
const s = () => useDiagram.getState();

function load(pinnedEvery: number) {
  useDiagram.setState(initialState, true);
  const { nodes, edges } = buildFixture({ boxes: 150, pinnedEvery, measured: true });
  useDiagram.setState({ nodes, edges });
  // The first change works out every arrow's sides (as opening a diagram does).
  dragTo('n0', { x: 0, y: 0 });
}

function dragTo(id: string, position: { x: number; y: number }) {
  s().onNodesChange([{ type: 'position', id, position, dragging: true }]);
}

/** Average milliseconds per run of `fn`. */
function timeIt(runs: number, fn: (i: number) => void): number {
  fn(0); // warm up
  const start = performance.now();
  for (let i = 0; i < runs; i++) fn(i);
  return (performance.now() - start) / runs;
}

beforeEach(() => {
  routes.count = 0;
});

describe('work per drag frame', () => {
  it("only re-routes arrows attached to the box being moved", () => {
    load(3);
    const attached = s().edges.filter((e) => e.source === 'n20' || e.target === 'n20');
    routes.count = 0;
    dragTo('n20', { x: 4500, y: 300 });
    // At most 4 candidate sides x 3 clearances for each attached arrow; the other ~200 cost nothing.
    expect(routes.count).toBeLessThanOrEqual(attached.length * 4 * 3);
  });

  it('does no routing when the moved box has no pinned arrows', () => {
    load(0);
    routes.count = 0;
    for (let i = 1; i <= 10; i++) dragTo('n20', { x: 4400 + i * 5, y: 300 });
    expect(routes.count).toBe(0);
  });

  it('keeps unrelated arrows as the same objects, so they do not re-render', () => {
    load(3);
    const before = new Map(s().edges.map((e) => [e.id, e]));
    dragTo('n20', { x: 4500, y: 300 });
    const changed = s().edges.filter((e) => before.get(e.id) !== e);
    expect(changed.every((e) => e.source === 'n20' || e.target === 'n20')).toBe(true);
  });
});

describe('time budgets', () => {
  it('routes one arrow in well under a millisecond', () => {
    const a = { x: 0, y: 0, width: 120, height: 48 };
    const b = { x: 400, y: 200, width: 120, height: 48 };
    const ms = timeIt(500, () =>
      routeOrthogonal({ rect: a, side: 'right', point: sidePoint(a, 'right') }, { rect: b, side: 'top', point: sidePoint(b, 'top') }),
    );
    expect(ms).toBeLessThan(1); // ~0.3 ms today
  });

  it('handles a drag frame quickly, even with many pinned arrows', () => {
    load(3);
    const ms = timeIt(60, (i) => dragTo('n20', { x: 4400 + i * 5, y: 300 + (i % 7) }));
    expect(ms).toBeLessThan(8); // ~1 ms today; a 60 fps frame is 16 ms in total
  });

  it('works out every arrow when a large diagram opens', () => {
    const ms = timeIt(5, () => load(3));
    expect(ms).toBeLessThan(250); // ~30 ms today
  });
});
