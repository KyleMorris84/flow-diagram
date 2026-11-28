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
  const handle = nodeLocator(page, a.id).locator('.react-flow__handle-right.source');
  const hb = (await handle.boundingBox())!;
  const cb = await centerOf(page, b.id);
  await drag(page, { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, { x: cb.x + 10, y: cb.y + 5 });

  let d = await diagram(page);
  expect(d.edges).toHaveLength(1);
  expect(d.edges[0]).toMatchObject({ source: a.id, target: b.id, sourceHandle: 's-right', targetHandle: 't-left' });
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);

  // Move B below A: the arrow stays connected and switches to bottom→top.
  await drag(page, cb, { x: ca.x, y: ca.y + 250 });
  d = await diagram(page);
  expect(d.edges).toHaveLength(1);
  expect(d.edges[0]).toMatchObject({ sourceHandle: 's-bottom', targetHandle: 't-top' });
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

  test('quick-add copies the source shape, but a decision leads to a process box', async ({ page }) => {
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
    expect(shapes).toEqual(['terminator', 'terminator', 'decision', 'process']);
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
