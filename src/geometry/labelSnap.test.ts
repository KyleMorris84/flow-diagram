import { describe, expect, it } from 'vitest';
import { snapLabel } from './labelSnap';

const size = { width: 40, height: 20 };
// A straight arrow from (0,100) to (200,100), and an L-shaped one.
const straight = [
  { x: 0, y: 100 },
  { x: 200, y: 100 },
];
const elbow = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 300 },
];

describe('snapLabel', () => {
  it('snaps to the middle of the line, with a guide across it', () => {
    const s = snapLabel({ x: 104, y: 70 }, size, straight, [], 6);
    expect(s.dx).toBe(-4);
    expect(s.dy).toBe(0); // too far from the line to snap onto it
    expect(s.guides).toContainEqual(expect.objectContaining({ orientation: 'vertical', pos: 100 }));
    // The guide reaches from the line to the label.
    const g = s.guides.find((x) => x.orientation === 'vertical' && x.pos === 100)!;
    expect(g.from).toBeLessThanOrEqual(60);
    expect(g.to).toBeGreaterThanOrEqual(100);
  });

  it('snaps onto the line and to its middle at once, with both guides', () => {
    const s = snapLabel({ x: 97, y: 103 }, size, straight, [], 6);
    expect({ dx: s.dx, dy: s.dy }).toEqual({ dx: 3, dy: -3 });
    expect(s.guides).toContainEqual(expect.objectContaining({ orientation: 'horizontal', pos: 100 }));
    expect(s.guides).toContainEqual(expect.objectContaining({ orientation: 'vertical', pos: 100 }));
  });

  it('does nothing away from the middle and the line', () => {
    const s = snapLabel({ x: 150, y: 60 }, size, straight, [], 6);
    expect({ dx: s.dx, dy: s.dy, guides: s.guides }).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('uses the section of an elbowed arrow the label is beside', () => {
    // Beside the vertical section (100,0)→(100,300): its middle is y = 150.
    const s = snapLabel({ x: 130, y: 147 }, size, elbow, [], 6);
    expect(s.dy).toBe(3);
    expect(s.guides).toContainEqual(expect.objectContaining({ orientation: 'horizontal', pos: 150 }));
  });

  it("also snaps to the whole arrow's halfway point when it is on that section", () => {
    // Total length 400, so halfway is 200 along: (100, 100) on the vertical section.
    const s = snapLabel({ x: 130, y: 104 }, size, elbow, [], 6);
    expect(s.dy).toBe(-4);
  });
});
