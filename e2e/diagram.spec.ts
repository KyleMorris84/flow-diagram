import { expect, test, type Page } from '@playwright/test';

interface NodeInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  shape: string;
  selected: boolean;
  fixedWidth?: number;
}
interface EdgeInfo {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

/** Reads the diagram straight from the store (exposed on window in dev). */
async function diagram(page: Page): Promise<{ nodes: NodeInfo[]; edges: EdgeInfo[]; past: number }> {
  return page.evaluate(() => {
    const s = (window as any).__diagram.getState();
    return {
      nodes: s.nodes.map((n: any) => ({
        id: n.id,
        x: n.position.x,
        y: n.position.y,
        width: n.measured?.width ?? 0,
        height: n.measured?.height ?? 0,
        text: n.data.text,
        shape: n.data.shape ?? 'process',
        selected: !!n.selected,
        fixedWidth: n.data.fixedWidth,
      })),
      edges: s.edges.map((e: any) => ({ source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
      past: s.past.length,
    };
  });
}

/** Right-click → "Add shape here" at a screen point, type text, commit with Escape. */
async function addBoxAt(page: Page, x: number, y: number, text: string, shape = 'Process') {
  await page.mouse.click(x, y, { button: 'right' });
  await page.getByRole('group', { name: 'Add shape here' }).getByRole('menuitem', { name: shape, exact: true }).click();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

function nodeLocator(page: Page, id: string) {
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

async function centerOf(page: Page, id: string) {
  const box = (await nodeLocator(page, id).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/**
 * Presses on a box and drags it so its top-left would land at `to` (before
 * snapping). Leaves the mouse button held so the test can inspect guides.
 */
async function holdDragTo(page: Page, id: string, to: { x: number; y: number }) {
  const c = await centerOf(page, id);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  // Get the drag going, then measure where the node actually is.
  await page.mouse.move(c.x + 4, c.y + 4, { steps: 2 });
  const now = (await diagram(page)).nodes.find((n) => n.id === id)!;
  await page.mouse.move(c.x + 4 + (to.x - now.x), c.y + 4 + (to.y - now.y), { steps: 15 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('opens straight to an empty canvas with a hint', async ({ page }) => {
  await expect(page.getByText('Start your diagram')).toBeVisible();
  expect((await diagram(page)).nodes).toHaveLength(0);
});

test('toolbar creates a box in edit mode, and the box grows with its text', async ({ page }) => {
  await page.getByRole('button', { name: 'Add Process' }).click();
  await expect(page.getByRole('textbox', { name: 'Box text' })).toBeFocused();
  await page.keyboard.type('Hi');
  await page.keyboard.press('Escape');
  const small = (await diagram(page)).nodes[0];
  expect(small.text).toBe('Hi');
  expect(small.width).toBe(120);

  // Double-click to edit, type a longer label: the box widens up to its max, then wraps.
  await nodeLocator(page, small.id).dblclick();
  await page.keyboard.type('A much longer label that should wrap onto more than one line');
  await page.keyboard.press('Escape');
  const big = (await diagram(page)).nodes[0];
  expect(big.width).toBeGreaterThan(200);
  expect(big.width).toBeLessThanOrEqual(280);
  expect(big.height).toBeGreaterThan(small.height);
});

test('typing on a selected box replaces its text', async ({ page }) => {
  await addBoxAt(page, 400, 300, 'Old');
  await page.keyboard.type('New');
  await page.keyboard.press('Escape');
  expect((await diagram(page)).nodes[0].text).toBe('New');
});

test('connects boxes by dropping anywhere on the target, and the arrow follows when boxes move', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 700, 300, 'B');
  const [a, b] = (await diagram(page)).nodes;

  const ca = await centerOf(page, a.id);
  await page.mouse.move(ca.x, ca.y); // hover to reveal connection points
  const handle = nodeLocator(page, a.id).locator('[data-handleid="s-right"]');
  const hb = (await handle.boundingBox())!;
  const cb = await centerOf(page, b.id);
  await drag(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, { x: cb.x + 10, y: cb.y + 5 });

  let d = await diagram(page);
  expect(d.edges).toHaveLength(1);
  expect(d.edges[0]).toMatchObject({ source: a.id, target: b.id, sourceHandle: 's-right', targetHandle: 't-left' });
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);

  // Dragged-out arrows are locked at both ends: from the dot it started at, into the side facing it.
  expect((await edgeData(page)).data).toEqual({ sourceSide: 'right', targetSide: 'left' });

  // Move B below A: the arrow stays connected and keeps its connection points.
  await drag(page, cb, { x: ca.x, y: ca.y + 250 });
  d = await diagram(page);
  expect(d.edges).toHaveLength(1);
  expect(d.edges[0]).toMatchObject({ sourceHandle: 's-right', targetHandle: 't-left' });
});

test('dropping a new arrow exactly on a connection dot locks it to that dot', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 700, 300, 'B');
  const [a, b] = (await diagram(page)).nodes;
  const ca = await centerOf(page, a.id);
  await page.mouse.move(ca.x, ca.y);
  const from = (await nodeLocator(page, a.id).locator('[data-handleid="s-bottom"]').boundingBox())!;
  const to = (await nodeLocator(page, b.id).locator('[data-handleid="s-top"]').boundingBox())!;
  await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height / 2 });
  expect(await edgeData(page)).toMatchObject({
    data: { sourceSide: 'bottom', targetSide: 'top' },
    sourceHandle: 's-bottom',
    targetHandle: 't-top',
  });
  // Arrows from the + buttons stay automatic.
  await page.mouse.move(ca.x, ca.y);
  await page.getByRole('button', { name: 'Add connected box left' }).click();
  await page.keyboard.press('Escape');
  const edges = await page.evaluate(() => (window as any).__diagram.getState().edges.map((e: any) => e.data ?? null));
  expect(edges[1]).toBeNull();
});

test('bigger shapes get more connection points, and arrows can attach off-centre', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 700, 300, 'B');
  const [a, b] = (await diagram(page)).nodes;
  const dots = (id: string, side: string) => nodeLocator(page, id).locator(`.react-flow__handle.source.react-flow__handle-${side}`);
  // A default 120px-wide box: three along the top, one on each short side.
  await expect(dots(a.id, 'top')).toHaveCount(3);
  await expect(dots(a.id, 'left')).toHaveCount(1);

  const ca = await centerOf(page, a.id);
  await page.mouse.move(ca.x, ca.y);
  const from = (await nodeLocator(page, a.id).locator('[data-handleid="s-bottom@0.75"]').boundingBox())!;
  const to = (await nodeLocator(page, b.id).locator('[data-handleid="s-top@0.25"]').boundingBox())!;
  await drag(page, { x: from.x + from.width / 2, y: from.y + from.height / 2 }, { x: to.x + to.width / 2, y: to.y + to.height / 2 });
  expect(await edgeData(page)).toMatchObject({
    data: { sourceSide: 'bottom', sourceOffset: 0.75, targetSide: 'top', targetOffset: 0.25 },
    sourceHandle: 's-bottom@0.75',
    targetHandle: 't-top@0.25',
  });

  // Widening A adds more points along its top and bottom.
  await page.evaluate((id) => {
    const s = (window as any).__diagram.getState();
    s.onNodesChange([{ type: 'dimensions', id, dimensions: { width: 300, height: 48 }, resizing: true, setAttributes: true }]);
  }, a.id);
  await expect.poll(() => dots(a.id, 'top').count()).toBeGreaterThan(3);
});

test('quick-add button creates a connected box one gap away', async ({ page }) => {
  await addBoxAt(page, 400, 300, 'Start');
  const [a] = (await diagram(page)).nodes;
  const ca = await centerOf(page, a.id);
  await page.mouse.move(ca.x, ca.y);
  await page.getByRole('button', { name: 'Add connected box right' }).click();
  await page.keyboard.type('Next');
  await page.keyboard.press('Escape');

  const d = await diagram(page);
  expect(d.nodes).toHaveLength(2);
  expect(d.edges).toEqual([expect.objectContaining({ source: a.id, target: d.nodes[1].id })]);
  const [first, second] = d.nodes;
  expect(second.x - (first.x + first.width)).toBe(80);
  expect(second.text).toBe('Next');

  // Creating + typing is a single undo step.
  await page.keyboard.press('Control+z');
  expect((await diagram(page)).nodes).toHaveLength(1);
});

test('marquee selects boxes inside the drawn area and moves them together', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'One');
  await addBoxAt(page, 550, 300, 'Two');
  await addBoxAt(page, 900, 600, 'Outside');
  await drag(page, { x: 150, y: 200 }, { x: 700, y: 400 });

  let d = await diagram(page);
  expect(d.nodes.map((n) => n.selected)).toEqual([true, true, false]);

  const before = d.nodes.map((n) => ({ x: n.x, y: n.y }));
  const c = await centerOf(page, d.nodes[0].id);
  await drag(page, c, { x: c.x + 37, y: c.y + 113 });
  d = await diagram(page);
  const dx0 = d.nodes[0].x - before[0].x;
  const dx1 = d.nodes[1].x - before[1].x;
  expect(dx0).not.toBe(0);
  expect(dx0).toBe(dx1);
  expect(d.nodes[2].x).toBe(before[2].x);
});

test('right-click opens a menu; right-drag pans without one', async ({ page }) => {
  await page.mouse.click(500, 400, { button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  const viewport = page.locator('.react-flow__viewport');
  const before = await viewport.getAttribute('style');
  await page.mouse.move(500, 400);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(650, 480, { steps: 10 });
  await page.mouse.up({ button: 'right' });
  expect(await viewport.getAttribute('style')).not.toBe(before);
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('scroll wheel zooms', async ({ page }) => {
  const viewport = page.locator('.react-flow__viewport');
  const before = await viewport.getAttribute('style');
  await page.mouse.move(500, 400);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => viewport.getAttribute('style')).not.toBe(before);
  expect(await viewport.getAttribute('style')).toMatch(/scale\((?!1\))/);
});

test('resizing fixes the width; text then wraps and the box grows taller', async ({ page }) => {
  await addBoxAt(page, 400, 300, 'Box');
  const [n] = (await diagram(page)).nodes;
  await nodeLocator(page, n.id).click();
  const handle = nodeLocator(page, n.id).locator('.react-flow__resize-control.handle.bottom.right');
  const hb = (await handle.boundingBox())!;
  await drag(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, { x: hb.x + 100, y: hb.y + 40 });

  let d = await diagram(page);
  expect(d.nodes[0].fixedWidth).toBeGreaterThan(200);
  const height = d.nodes[0].height;

  await nodeLocator(page, n.id).dblclick();
  await page.keyboard.type('Lots and lots of words that will definitely need to wrap over several lines in this box');
  await page.keyboard.press('Escape');
  d = await diagram(page);
  expect(d.nodes[0].width).toBe(d.nodes[0].fixedWidth);
  expect(d.nodes[0].height).toBeGreaterThan(height);
});

test('shows alignment guides and snaps while dragging', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 600, 500, 'B');
  const [a, b] = (await diagram(page)).nodes;
  // Drop B 3px below A's top edge: it should snap level with A.
  await holdDragTo(page, b.id, { x: b.x, y: a.y + 3 });
  // (Thin SVG lines have no area, so check presence rather than visibility.)
  await expect.poll(() => page.locator('.guide-line').count()).toBeGreaterThan(0);
  await page.mouse.up();
  await expect(page.locator('.guide-line')).toHaveCount(0);
  const d = await diagram(page);
  expect(d.nodes[1].y).toBe(d.nodes[0].y);
});

test('holding Alt turns snapping off', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 600, 500, 'B');
  const [a, b] = (await diagram(page)).nodes;
  await page.keyboard.down('Alt');
  await holdDragTo(page, b.id, { x: b.x, y: a.y + 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect((await diagram(page)).nodes[1].y).toBe(a.y + 3);
});

test('shows equal-spacing markers when continuing a gap', async ({ page }) => {
  await addBoxAt(page, 200, 300, 'A');
  await addBoxAt(page, 450, 300, 'B');
  await addBoxAt(page, 800, 500, 'C');
  const [a, b, c] = (await diagram(page)).nodes;
  const gap = b.x - (a.x + a.width);
  // Drop C 2px past "same gap again" to the right of B, level with the row.
  await holdDragTo(page, c.id, { x: b.x + b.width + gap + 2, y: b.y });
  await expect.poll(() => page.locator('.spacing-marker').count()).toBeGreaterThan(0);
  await page.mouse.up();
  const d = await diagram(page);
  expect(d.nodes[2].x - (d.nodes[1].x + d.nodes[1].width)).toBe(gap);
});

test('delete, undo, redo, copy and paste', async ({ page }) => {
  await addBoxAt(page, 400, 300, 'Keep');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  let d = await diagram(page);
  expect(d.nodes).toHaveLength(2);
  expect(d.nodes[1].x - d.nodes[0].x).toBe(24);

  await page.keyboard.press('Delete');
  expect((await diagram(page)).nodes).toHaveLength(1);
  await page.keyboard.press('Control+z');
  expect((await diagram(page)).nodes).toHaveLength(2);
  await page.keyboard.press('Control+y');
  expect((await diagram(page)).nodes).toHaveLength(1);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  d = await diagram(page);
  expect(d.nodes).toHaveLength(0);
});

test('diagram survives a page reload', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'A');
  await addBoxAt(page, 700, 300, 'B');
  await page.waitForTimeout(500); // auto-save is debounced
  await page.reload();
  const d = await diagram(page);
  expect(d.nodes.map((n) => n.text)).toEqual(['A', 'B']);
});

test.describe('shapes', () => {
  test('toolbar adds a decision diamond that grows to fit its text inside the outline', async ({ page }) => {
    await page.getByRole('button', { name: 'Add Decision' }).click();
    await page.keyboard.type('Is the item in stock?');
    await page.keyboard.press('Escape');
    const [n] = (await diagram(page)).nodes;
    expect(n.shape).toBe('decision');
    const text = (await nodeLocator(page, n.id).locator('.box-text').boundingBox())!;
    // A w×h text block fits inside a W×H diamond when w/W + h/H ≤ 1.
    expect(text.width / n.width + text.height / n.height).toBeLessThanOrEqual(1);
  });

  test('right-click adds any shape at the cursor', async ({ page }) => {
    await addBoxAt(page, 400, 300, 'Users', 'Database');
    const [n] = (await diagram(page)).nodes;
    expect(n.shape).toBe('database');
    await expect(nodeLocator(page, n.id).locator('.shape-outline .shape-detail')).toHaveCount(1);
  });

  test('quick-add always adds a rectangle, whatever the source shape', async ({ page }) => {
    await addBoxAt(page, 300, 300, 'Start', 'Start / End');
    const [start] = (await diagram(page)).nodes;
    await page.mouse.move(...(Object.values(await centerOf(page, start.id)).slice(0, 2) as [number, number]));
    await page.getByRole('button', { name: 'Add connected box right' }).click();
    await page.keyboard.press('Escape');

    await addBoxAt(page, 300, 500, 'Ok?', 'Decision');
    const decision = (await diagram(page)).nodes[2];
    const c = await centerOf(page, decision.id);
    await page.mouse.move(c.x, c.y);
    await page.getByRole('button', { name: 'Add connected box right' }).click();
    await page.keyboard.press('Escape');

    const shapes = (await diagram(page)).nodes.map((n) => n.shape);
    expect(shapes).toEqual(['terminator', 'process', 'decision', 'process']);
  });

  test('change shape from the context menu keeps text and arrows', async ({ page }) => {
    await addBoxAt(page, 300, 300, 'A');
    await addBoxAt(page, 600, 300, 'B');
    const [a, b] = (await diagram(page)).nodes;
    await page.evaluate(([x, y]) => (window as any).__diagram.getState().connect(x, y), [a.id, b.id]);

    const c = await centerOf(page, a.id);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await page.getByRole('group', { name: 'Change shape' }).getByRole('menuitem', { name: 'Ellipse' }).click();

    const d = await diagram(page);
    expect(d.nodes[0]).toMatchObject({ shape: 'ellipse', text: 'A' });
    expect(d.edges).toHaveLength(1);
    await page.keyboard.press('Control+z');
    expect((await diagram(page)).nodes[0].shape).toBe('process');
  });
});

test.describe('visual regressions', () => {
  test('quick-add buttons sit above neighbouring boxes', async ({ page }) => {
    await addBoxAt(page, 400, 300, 'Top');
    await addBoxAt(page, 400, 395, 'Just below');
    const [top] = (await diagram(page)).nodes;
    const c = await centerOf(page, top.id);
    await page.mouse.move(c.x, c.y);
    const button = page.getByRole('button', { name: 'Add connected box bottom' });
    const b = (await button.boundingBox())!;
    // Whatever is on top at the button's centre must be the button itself.
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null,
      [b.x + b.width / 2, b.y + b.height / 2],
    );
    expect(hit).toBe('Add connected box bottom');
  });

  test('controls grow gently with zoom, not in proportion to it', async ({ page }) => {
    await addBoxAt(page, 640, 360, 'Zoom me');
    const [n] = (await diagram(page)).nodes;
    const measure = async () => {
      const c = await centerOf(page, n.id);
      await page.mouse.move(c.x, c.y);
      const button = (await page.getByRole('button', { name: 'Add connected box right' }).boundingBox())!.width;
      const zoom = await page
        .locator('.react-flow__viewport')
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
      return { button, zoom };
    };
    const before = await measure();
    await page.mouse.move(640, 360);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
    await page.waitForTimeout(300);
    const after = await measure();
    const zoomRatio = after.zoom / before.zoom;
    expect(zoomRatio).toBeGreaterThan(2);
    expect(after.button).toBeGreaterThan(before.button * 1.2);
    expect(after.button).toBeLessThan(before.button * zoomRatio * 0.8);
  });

  test('a multi-selection has no extra group box', async ({ page }) => {
    await addBoxAt(page, 300, 300, 'One');
    await addBoxAt(page, 550, 300, 'Two');
    await drag(page, { x: 150, y: 200 }, { x: 700, y: 400 });
    await expect(page.locator('.react-flow__nodesselection-rect')).toBeHidden();
  });

  test('the typing placeholder stays on one line', async ({ page }) => {
    await page.getByRole('button', { name: 'Add Sticky note' }).click();
    const placeholderHeight = await page
      .getByRole('textbox', { name: 'Box text' })
      .evaluate((el) => {
        const cs = getComputedStyle(el, '::before');
        return { whiteSpace: cs.whiteSpace };
      });
    // Either value means "never wrap" (contenteditable keeps whitespace, so Chrome reports `pre`).
    expect(['nowrap', 'pre']).toContain(placeholderHeight.whiteSpace);
  });

  test('changing shape keeps the node centred', async ({ page }) => {
    await addBoxAt(page, 500, 300, 'A wide process box label');
    const before = (await diagram(page)).nodes[0];
    const c = await centerOf(page, before.id);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await page.getByRole('group', { name: 'Change shape' }).getByRole('menuitem', { name: 'Circle' }).click();
    await expect.poll(async () => (await diagram(page)).nodes[0].width).not.toBe(before.width);
    const after = (await diagram(page)).nodes[0];
    expect(after.x + after.width / 2).toBeCloseTo(before.x + before.width / 2, 0);
    expect(after.y + after.height / 2).toBeCloseTo(before.y + before.height / 2, 0);
  });

  test('arrows end in the arrowhead tip, exactly at the target edge', async ({ page }) => {
    await addBoxAt(page, 400, 200, 'A');
    await addBoxAt(page, 400, 400, 'B');
    const [a, b] = (await diagram(page)).nodes;
    await page.evaluate(([x, y]) => (window as any).__diagram.getState().connect(x, y), [a.id, b.id]);
    const d = await page.locator('.react-flow__edge-path').getAttribute('d');
    const end = d!.trim().split(/[ML ,]+/).filter(Boolean).map(Number).slice(-1)[0];
    // The line stops inside the 10px-long arrowhead, short of the target's top edge…
    expect(b.y - end).toBeGreaterThan(3);
    expect(b.y - end).toBeLessThan(10);
    // …and starts exactly on the source's bottom edge.
    const start = d!.trim().split(/[ML ,]+/).filter(Boolean).map(Number).slice(0, 2)[1];
    expect(start).toBeCloseTo(a.y + a.height, 0);
  });
});

/** Two connected boxes side by side; returns their ids and the edge id. */
async function connectedPair(page: Page, gap = 300) {
  await addBoxAt(page, 400, 300, 'A');
  await addBoxAt(page, 400 + gap, 300, 'B');
  const [a, b] = (await diagram(page)).nodes;
  const edgeId = await page.evaluate(([x, y]) => {
    const s = (window as any).__diagram.getState();
    s.connect(x, y);
    s.clearSelection();
    return (window as any).__diagram.getState().edges[0].id as string;
  }, [a.id, b.id]);
  return { a, b, edgeId };
}

async function edgeData(page: Page) {
  return page.evaluate(() => {
    const e = (window as any).__diagram.getState().edges[0];
    return { data: e.data ?? null, targetHandle: e.targetHandle, sourceHandle: e.sourceHandle };
  });
}

/** Polyline points of the first arrow's path (corners only). */
async function routePoints(page: Page) {
  const d = (await page.locator('.react-flow__edge-path').first().getAttribute('d'))!;
  const nums = d.replace(/[MLQ]/g, ' ').trim().split(/[\s,]+/).map(Number);
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
  return pts;
}

test.describe('arrow labels', () => {
  test('double-click an arrow to add a label that sits above it', async ({ page }) => {
    const { a } = await connectedPair(page);
    const path = page.locator('.react-flow__edge').first();
    const box = (await path.boundingBox())!;
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.type('Yes');
    await page.keyboard.press('Escape');

    expect((await edgeData(page)).data).toEqual({ label: 'Yes' });
    const label = (await page.locator('.edge-label').boundingBox())!;
    const lineY = (await centerOf(page, a.id)).y;
    expect(label.y + label.height).toBeLessThanOrEqual(lineY);
    expect(label.y + label.height).toBeGreaterThan(lineY - 15);
  });

  test('labels can be dragged, and keep their place along the arrow when shapes move', async ({ page }) => {
    const { a, b, edgeId } = await connectedPair(page);
    await page.evaluate((id) => (window as any).__diagram.getState().setEdgeLabel(id, 'Moved'), edgeId);
    const label = page.locator('.edge-label');
    const centre = async () => {
      const r = (await label.boundingBox())!;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    // Drag it a quarter of the way along the arrow, a little above the line.
    const start = await centre();
    const lineLeft = a.x + a.width;
    const lineLength = b.x - lineLeft;
    const to = { x: start.x - lineLength / 4, y: start.y - 20 };
    await page.keyboard.down('Alt'); // exact placement, no snapping
    await drag(page, start, to);
    await page.keyboard.up('Alt');
    const dropped = await centre();
    expect(Math.abs(dropped.x - to.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(dropped.y - to.y)).toBeLessThanOrEqual(1);
    const { data } = await edgeData(page);
    expect(data.labelT).toBeGreaterThan(0.2);
    expect(data.labelT).toBeLessThan(0.3);

    // Undo restores the original position in one step.
    await page.keyboard.press('Control+z');
    expect((await edgeData(page)).data.labelT).toBeUndefined();
    await page.keyboard.press('Control+y');

    // Stretching the arrow by 100px moves the label by its share of that, smoothly, and keeps it level.
    const cb = await centerOf(page, b.id);
    const before = await centre();
    await page.mouse.move(cb.x, cb.y);
    await page.mouse.down();
    let last = before;
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(cb.x + i * 10, cb.y);
      const now = await centre();
      expect(Math.abs(now.x - last.x)).toBeLessThan(6); // no hops
      expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(1);
      last = now;
    }
    await page.mouse.up();
    const after = await centre();
    expect(Math.abs(after.x - before.x - 100 * (await edgeData(page)).data.labelT)).toBeLessThanOrEqual(3);
  });
});

test.describe('arrow label selection and snapping', () => {
  async function labelledPair(page: Page) {
    const pair = await connectedPair(page);
    await page.evaluate((id) => (window as any).__diagram.getState().setEdgeLabel(id, 'Label'), pair.edgeId);
    return pair;
  }
  const centreOf = async (page: Page, selector: string) => {
    const r = (await page.locator(selector).first().boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  test('clicking a label frames it like a selected shape', async ({ page }) => {
    await labelledPair(page);
    const label = page.locator('.edge-label');
    const frame = () => label.evaluate((el) => getComputedStyle(el, '::after').borderTopStyle);
    expect(await frame()).toBe('none');
    await label.click();
    await expect(label).toHaveClass(/is-selected/);
    expect(await frame()).toBe('solid');
    // The frame sits just outside the label, like a shape's.
    const inset = await label.evaluate((el) => getComputedStyle(el, '::after').top);
    expect(parseFloat(inset)).toBeLessThan(0);

    // Typing in it looks the same: same box, same frame, no extra ring.
    const look = () =>
      label.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const after = getComputedStyle(el, '::after');
        return { box: [r.x, r.y, r.width, r.height].map(Math.round), frame: [after.top, after.borderTopWidth, after.borderRadius], shadow: getComputedStyle(el).boxShadow };
      });
    const selected = await look();
    await page.keyboard.press('Enter');
    await expect(label).toHaveClass(/is-editing/);
    expect(await look()).toEqual(selected);
  });

  test('a dragged label snaps into line with shapes and shows a guide', async ({ page }) => {
    const { a } = await labelledPair(page);
    // A third box below, between A and B.
    await addBoxAt(page, 560, 500, 'C');
    const c = (await diagram(page)).nodes[2];
    const cCentre = await centerOf(page, c.id);
    const start = await centreOf(page, '.edge-label');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    // Just off C's centre line, and well clear of the arrow.
    await page.mouse.move(cCentre.x + 3, start.y - 40, { steps: 10 });
    const held = await centreOf(page, '.edge-label');
    expect(Math.abs(held.x - cCentre.x)).toBeLessThanOrEqual(0.5);
    expect(await page.locator('.guide-line').count()).toBeGreaterThan(0);
    await page.mouse.up();
    await expect(page.locator('.guide-line')).toHaveCount(0);
    expect((await diagram(page)).nodes.find((n) => n.id === a.id)).toBeTruthy();
  });

  test('a dragged label snaps onto its own line, unless Alt is held', async ({ page }) => {
    const { a } = await labelledPair(page);
    const lineY = (await centerOf(page, a.id)).y;
    const start = await centreOf(page, '.edge-label');

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 60, lineY - 3, { steps: 10 });
    await page.mouse.up();
    expect(Math.abs((await centreOf(page, '.edge-label')).y - lineY)).toBeLessThanOrEqual(0.5);

    const now = await centreOf(page, '.edge-label');
    await page.keyboard.down('Alt');
    await page.mouse.move(now.x, now.y);
    await page.mouse.down();
    await page.mouse.move(now.x, lineY - 4, { steps: 4 });
    await page.mouse.move(now.x, lineY - 4);
    await page.mouse.up();
    await page.keyboard.up('Alt');
    expect(Math.abs((await centreOf(page, '.edge-label')).y - (lineY - 4))).toBeLessThanOrEqual(0.5);
  });

  test('a dragged label snaps to the middle of its line, with a guide across it', async ({ page }) => {
    const { a, b } = await labelledPair(page);
    const ra = (await nodeLocator(page, a.id).boundingBox())!;
    const rb = (await nodeLocator(page, b.id).boundingBox())!;
    const middleX = (ra.x + ra.width + rb.x) / 2;
    const start = await centreOf(page, '.edge-label');

    // Off to one side first, then back to just off the middle, well above the line.
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 80, start.y - 30, { steps: 8 });
    await page.mouse.move(start.x + (middleX - start.x) + 4, start.y - 30, { steps: 8 });
    const held = await centreOf(page, '.edge-label');
    expect(Math.abs(held.x - middleX)).toBeLessThanOrEqual(1);
    // A vertical guide through the middle: an SVG line with x1 === x2.
    const vertical = await page
      .locator('.guide-line')
      .evaluateAll((els) => els.filter((el) => el.getAttribute('x1') === el.getAttribute('x2')).length);
    expect(vertical).toBeGreaterThan(0);
    await page.mouse.up();
    await expect(page.locator('.guide-line')).toHaveCount(0);
  });
});

test.describe('pinned connection points', () => {
  test('dragging an arrow end onto a connection point locks it there', async ({ page }) => {
    const { a, b, edgeId } = await connectedPair(page);
    await page.evaluate((id) => (window as any).__diagram.getState().selectEdgeOnly(id), edgeId);
    const end = (await page.locator('.react-flow__edgeupdater-target').boundingBox())!;
    const dot = (await nodeLocator(page, b.id).locator('[data-handleid="s-bottom"]').boundingBox())!;
    await drag(page, { x: end.x + end.width / 2, y: end.y + end.height / 2 }, { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 });
    expect(await edgeData(page)).toMatchObject({ data: { targetSide: 'bottom' }, targetHandle: 't-bottom' });

    // Move B to the far left of A: the arrow keeps entering B from the bottom...
    const cb = await centerOf(page, b.id);
    await drag(page, cb, { x: cb.x - 600, y: cb.y + 40 });
    expect((await edgeData(page)).targetHandle).toBe('t-bottom');

    // ...and its route goes around both boxes rather than through them.
    const pts = await routePoints(page);
    const d = await diagram(page);
    for (const n of d.nodes) {
      const inner = { x: n.x + 2, y: n.y + 2, w: n.width - 4, h: n.height - 4 };
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i];
        const q = pts[i + 1];
        const crosses =
          Math.max(p.x, q.x) > inner.x && Math.min(p.x, q.x) < inner.x + inner.w &&
          Math.max(p.y, q.y) > inner.y && Math.min(p.y, q.y) < inner.y + inner.h;
        expect(crosses, `segment ${i} crosses ${n.text}`).toBe(false);
      }
    }
    expect(a.id).toBeTruthy();
  });

  test('dropping an arrow end on the middle of a shape makes it automatic again', async ({ page }) => {
    const { b, edgeId } = await connectedPair(page);
    await page.evaluate((id) => {
      const s = (window as any).__diagram.getState();
      s.reconnect(id, 'target', s.edges[0].target, 'bottom');
      s.selectEdgeOnly(id);
    }, edgeId);
    await expect(page.locator('.react-flow__edge.pinned-target')).toHaveCount(1);
    const end = (await page.locator('.react-flow__edgeupdater-target').boundingBox())!;
    const cb = await centerOf(page, b.id);
    await drag(page, { x: end.x + end.width / 2, y: end.y + end.height / 2 }, { x: cb.x + 10, y: cb.y });
    expect((await edgeData(page)).data).toBeNull();
    expect((await edgeData(page)).targetHandle).toBe('t-left');
  });

  test('right-click → Reset connection points', async ({ page }) => {
    const { edgeId } = await connectedPair(page);
    await page.evaluate((id) => {
      const s = (window as any).__diagram.getState();
      s.reconnect(id, 'source', s.edges[0].source, 'top');
    }, edgeId);
    const box = (await page.locator('.react-flow__edge').first().boundingBox())!;
    // Right-click on the arrow's horizontal run.
    const pts = await routePoints(page);
    const seg = pts.findIndex((p, i) => i < pts.length - 1 && p.y === pts[i + 1].y && Math.abs(p.x - pts[i + 1].x) > 40);
    const vp = await page.locator('.react-flow__viewport').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform));
    const mx = ((pts[seg].x + pts[seg + 1].x) / 2) * vp.a + vp.e;
    const my = pts[seg].y * vp.d + vp.f;
    expect(box).toBeTruthy();
    await page.mouse.click(mx, my, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Reset connection points' }).click();
    expect((await edgeData(page)).data).toBeNull();
  });
});

test.describe('quick-add shape menu', () => {
  test('resting on + shows a shape menu with the default highlighted', async ({ page }) => {
    await addBoxAt(page, 400, 300, 'Ok?', 'Decision');
    const [d] = (await diagram(page)).nodes;
    const c = await centerOf(page, d.id);
    await page.mouse.move(c.x, c.y);
    const plus = page.getByRole('button', { name: 'Add connected box right' });
    await plus.hover();
    const menu = page.getByRole('group', { name: 'Add shape right' });
    await expect(menu).toBeVisible();
    // A Process box is the default, whatever the source shape.
    await expect(menu.locator('.is-current')).toHaveAttribute('aria-label', 'Process');
    await menu.getByRole('button', { name: 'Database' }).click();
    await page.keyboard.press('Escape');
    const nodes = (await diagram(page)).nodes;
    expect(nodes.map((n) => n.shape)).toEqual(['decision', 'database']);
  });

  test('a quick click on + still adds the default shape straight away', async ({ page }) => {
    await addBoxAt(page, 400, 300, 'Start', 'Start / End');
    const [n] = (await diagram(page)).nodes;
    const c = await centerOf(page, n.id);
    await page.mouse.move(c.x, c.y);
    await page.getByRole('button', { name: 'Add connected box bottom' }).click();
    await page.keyboard.press('Escape');
    expect((await diagram(page)).nodes.map((x) => x.shape)).toEqual(['terminator', 'process']);
  });
});

test('spellcheck is off in every text editor', async ({ page }) => {
  const { edgeId } = await connectedPair(page);
  await nodeLocator(page, (await diagram(page)).nodes[0].id).dblclick();
  await expect(page.getByRole('textbox', { name: 'Box text' })).toHaveAttribute('spellcheck', 'false');
  await page.keyboard.press('Escape');
  await page.evaluate((id) => (window as any).__diagram.getState().startEditingLabel(id), edgeId);
  await expect(page.getByRole('textbox', { name: 'Arrow label' })).toHaveAttribute('spellcheck', 'false');
});

test('a box added from a Start/End keeps its gap and a right-angled arrow when its text gets long', async ({ page }) => {
  await addBoxAt(page, 300, 300, 'Start', 'Start / End');
  const [start] = (await diagram(page)).nodes;
  const c = await centerOf(page, start.id);
  await page.mouse.move(c.x, c.y);
  await page.getByRole('button', { name: 'Add connected box right' }).hover();
  await page.getByRole('group', { name: 'Add shape right' }).getByRole('button', { name: 'Process' }).click();
  await page.keyboard.type('Pull tasks from AireFlow and then do several other things');
  await page.keyboard.press('Escape');
  const [a, b] = (await diagram(page)).nodes;
  expect(b.x - (a.x + a.width)).toBe(80);
  const pts = await routePoints(page);
  for (let i = 1; i < pts.length; i++) {
    expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, `segment ${i} is diagonal`).toBe(true);
  }
});

test('right-click an arrow to make it double-headed, and back', async ({ page }) => {
  const { a } = await connectedPair(page);
  const pts = await routePoints(page);
  const vp = await page.locator('.react-flow__viewport').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform));
  const mid = { x: ((pts[0].x + pts[pts.length - 1].x) / 2) * vp.a + vp.e, y: pts[0].y * vp.d + vp.f };

  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Make double-headed' }).click();
  const path = page.locator('.react-flow__edge-path').first();
  await expect(path).toHaveAttribute('marker-start', /flow-arrow/);
  // The line now starts inside the source arrowhead, whose tip sits on the source's edge.
  const start = (await routePoints(page))[0];
  expect(start.x - (a.x + a.width)).toBe(6);

  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Make single-headed' }).click();
  await expect(path).not.toHaveAttribute('marker-start', /flow-arrow/);
});

test('arrows stay right-angled when created while zoomed in', async ({ page }) => {
  // Zooming makes React Flow report positions with floating-point noise (359.99995 for 360).
  for (const scroll of [-300, -137, -420, 260]) {
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole('button', { name: 'Add Start / End' }).click();
    await page.keyboard.type('Start');
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, scroll);
    await page.waitForTimeout(250);
    const [n] = (await diagram(page)).nodes;
    const c = await centerOf(page, n.id);
    await page.mouse.move(c.x, c.y);
    await page.getByRole('button', { name: 'Add connected box right' }).click();
    await page.keyboard.press('Escape');
    const pts = await routePoints(page);
    for (let i = 1; i < pts.length; i++) {
      const level = Math.abs(pts[i].x - pts[i - 1].x) < 0.01 || Math.abs(pts[i].y - pts[i - 1].y) < 0.01;
      expect(level, `zoom scroll ${scroll}: segment ${i} is diagonal`).toBe(true);
    }
  }
});

test.describe('export as image', () => {
  /** Opens the dialog, sets options and downloads; returns the file's bytes and name. */
  async function exportFile(page: Page, choose: (dialog: ReturnType<Page['getByRole']>) => Promise<void> = async () => {}) {
    await page.getByRole('button', { name: 'Export as image' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export as image' });
    await choose(dialog);
    const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download' }).click()]);
    const stream = await download.createReadStream();
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream) chunks.push(chunk as Uint8Array);
    const data = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    chunks.reduce((offset, c) => (data.set(c, offset), offset + c.length), 0);
    return { name: download.suggestedFilename(), data, text: new TextDecoder().decode(data), dialog };
  }

  /** Width and height from a PNG's header. */
  const pngSize = (png: Uint8Array) => {
    const view = new DataView(png.buffer, png.byteOffset);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  };

  test('downloads the whole diagram as a 2× PNG sized to fit it', async ({ page }) => {
    const { a, b } = await connectedPair(page);
    const { name, data, text, dialog } = await exportFile(page);
    await expect(dialog).toBeHidden();
    expect(name).toMatch(/^diagram .+\.png$/);
    expect(text.slice(1, 4)).toBe('PNG');
    // Both boxes plus 24px padding on each side, at 2×.
    const size = pngSize(data);
    const expectedWidth = b.x + b.width - a.x + 48;
    expect(Math.abs(size.width / 2 - expectedWidth)).toBeLessThanOrEqual(2);
    expect(Math.abs(size.height / 2 - (a.height + 48))).toBeLessThanOrEqual(2);
  });

  test('SVG export holds the shapes, arrow, label and text, without selection chrome', async ({ page }) => {
    const { a, edgeId } = await connectedPair(page);
    await page.evaluate((id) => {
      const s = (window as any).__diagram.getState();
      s.setEdgeLabel(id, 'Yes');
      s.selectOnly(s.nodes[0].id);
    }, edgeId);
    const { text: svg } = await exportFile(page, async (d) => {
      await d.getByRole('button', { name: 'SVG' }).click();
      await d.getByRole('button', { name: 'Whole diagram' }).click();
    });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('shape-body');
    expect(svg).toContain('flow-edge');
    expect(svg).toContain('marker-end');
    expect(svg).toContain('>Yes<');
    expect(svg).toContain('>A<');
    expect(svg).toContain('>B<');
    expect(svg).not.toContain('react-flow__handle');
    expect(svg).not.toContain('is-selected');
    expect(svg).toContain('@font-face');
    // The selection is back afterwards.
    expect((await diagram(page)).nodes.find((n) => n.id === a.id)!.selected).toBe(true);
  });

  test('exports only the selection when asked', async ({ page }) => {
    const { a } = await connectedPair(page);
    await page.evaluate((id) => (window as any).__diagram.getState().selectOnly(id), a.id);
    const { text: svg } = await exportFile(page, async (d) => {
      await expect(d.getByRole('button', { name: 'Selection' })).toHaveAttribute('aria-pressed', 'true');
      await d.getByRole('button', { name: 'SVG' }).click();
    });
    expect(svg).toContain('>A<');
    expect(svg).not.toContain('>B<');
    expect(svg).not.toContain('flow-edge');
  });

  test('transparent background, and a grid when there is one', async ({ page }) => {
    await connectedPair(page);
    const plain = await exportFile(page, async (d) => {
      await d.getByRole('button', { name: 'SVG' }).click();
      await d.getByRole('checkbox', { name: 'Fill' }).uncheck();
    });
    expect(plain.text).not.toMatch(/<svg[^>]*><rect/);

    const grid = await exportFile(page, async (d) => {
      await d.getByRole('checkbox', { name: 'Fill' }).check();
      await d.getByRole('checkbox', { name: 'Grid' }).check();
    });
    const svg = grid.text;
    expect(svg).toMatch(/<svg[^>]*><rect width="100%" height="100%" fill="[^"]+"\/>/);
    expect(svg).toContain('id="export-grid"');
  });

  test('Copy puts a PNG on the clipboard', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await connectedPair(page);
    await page.getByRole('button', { name: 'Export as image' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export as image' });
    await dialog.getByRole('button', { name: 'Copy' }).click();
    await expect(dialog.getByRole('status')).toHaveText(/Copied a \d+ × \d+ px image/);
    const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types));
    expect(types).toContain('image/png');
  });

  test('Ctrl+Shift+E opens the dialog and Escape closes it', async ({ page }) => {
    await connectedPair(page);
    await page.keyboard.press('Control+Shift+E');
    const dialog = page.getByRole('dialog', { name: 'Export as image' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Delete'); // must not delete anything behind the dialog
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect((await diagram(page)).nodes).toHaveLength(2);
  });
});
