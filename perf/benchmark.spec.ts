import { test } from '@playwright/test';
import { buildFixture } from '../src/perf/fixture';
import { STORAGE_KEY } from '../src/store/persistence';

/*
 * Opens a generated diagram and drags a box around, reporting how long the
 * page took to open and how long frames took during the drag. It prints
 * numbers rather than passing or failing: browser timings vary too much from
 * run to run (and machine to machine) to gate a build on. Compare runs before
 * and after a change, on the same machine, and repeat a run that looks odd.
 */

const CASES = [
  { boxes: 50, pinnedEvery: 0 },
  { boxes: 150, pinnedEvery: 0 },
  { boxes: 150, pinnedEvery: 3 },
];
const DRAG_MOVES = 60;

for (const { boxes, pinnedEvery } of CASES) {
  const name = `${boxes} boxes${pinnedEvery ? `, every ${pinnedEvery}rd arrow pinned` : ''}`;

  test(name, async ({ page }) => {
    const diagram = buildFixture({ boxes, pinnedEvery });
    // Seed the auto-save so the app opens straight into the diagram (only on the first load).
    await page.addInitScript(
      ([key, value]) => {
        if (sessionStorage.getItem('perf-seeded')) return;
        sessionStorage.setItem('perf-seeded', '1');
        localStorage.setItem(key, value);
      },
      [STORAGE_KEY, JSON.stringify({ version: 1, ...diagram })] as const,
    );

    const startedAt = Date.now();
    await page.goto('/');
    await page.locator('.react-flow__node').first().waitFor();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const openMs = Date.now() - startedAt;
    await page.waitForTimeout(500);

    // Record the time between animation frames while dragging a box.
    await page.evaluate(() => {
      const w = window as unknown as { frames: number[]; stopFrames: boolean };
      w.frames = [];
      w.stopFrames = false;
      let last = performance.now();
      const tick = () => {
        const now = performance.now();
        w.frames.push(now - last);
        last = now;
        if (!w.stopFrames) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const box = (await page.locator('.react-flow__node').nth(17).boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 0; i < DRAG_MOVES; i++) await page.mouse.move(from.x + i * 5, from.y + (i % 6) * 4);
    await page.mouse.up();
    const frames = await page.evaluate(() => {
      const w = window as unknown as { frames: number[]; stopFrames: boolean };
      w.stopFrames = true;
      return w.frames.slice(2).sort((a, b) => a - b);
    });

    const at = (p: number) => frames[Math.min(frames.length - 1, Math.floor(frames.length * p))].toFixed(0);
    console.log(
      `${name.padEnd(36)} open ${String(openMs).padStart(5)} ms | drag frames: median ${at(0.5)} ms, 90th percentile ${at(0.9)} ms`,
    );
  });
}
