import { expect, test, type Page } from '@playwright/test';

interface NodeInfo {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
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
        selected: !!n.selected,
        fixedWidth: n.data.fixedWidth,
      })),
      edges: s.edges.map((e: any) => ({ source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })),
      past: s.past.length,
    };
  });
}

/** Right-click → "Add box here" at a screen point, type text, commit with Escape. */
async function addBoxAt(page: Page, x: number, y: number, text: string) {
  await page.mouse.click(x, y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Add box here' }).click();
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
  await page.getByRole('button', { name: /Box/ }).click();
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
  await nodeLocator(page, a.id).getByRole('button', { name: 'Add connected box right' }).click();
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
