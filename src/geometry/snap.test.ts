import { describe, expect, it } from 'vitest';
import { alignmentGuides } from './guides';
import { quickCreatePosition } from './placement';
import { snapRect } from './snap';
import { spacingMarkers } from './spacing';

const box = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

describe('snapRect — alignment', () => {
  it('snaps left edges together when within threshold', () => {
    const result = snapRect(box(203, 300), [box(200, 0)], 6);
    expect(result.dx).toBe(-3);
    expect(result.guides).toContainEqual(expect.objectContaining({ orientation: 'vertical', pos: 200 }));
  });

  it('snaps centres together', () => {
    // other centre x = 250; moving (width 60) centre at 254 → snaps by -4
    const result = snapRect(box(224, 300, 60, 40), [box(200, 0)], 6);
    expect(result.dx).toBe(-4);
  });

  it('does not snap beyond the threshold', () => {
    const result = snapRect(box(220, 300), [box(200, 0)], 6);
    expect(result.dx).toBe(0);
    expect(result.dy).toBe(0);
  });

  it('snaps both axes independently', () => {
    const result = snapRect(box(402, 104), [box(0, 100), box(400, 400)], 6);
    expect(result.dx).toBe(-2);
    expect(result.dy).toBe(-4);
  });
});

describe('snapRect — equal spacing', () => {
  it('centres a box between two neighbours in the same row', () => {
    // A ends at 100, B starts at 400 → free space 300, box 100 → centred at x=200
    const result = snapRect(box(197, 500), [box(0, 500), box(400, 500)], 6);
    expect(result.dx).toBe(3);
    expect(result.spacings.filter((s) => s.orientation === 'horizontal')).toHaveLength(2);
  });

  it('continues an existing gap', () => {
    // A [0,100], B [180,280] → gap 80; next box should land at 360
    const result = snapRect(box(364, 0), [box(0, 0), box(180, 0)], 6);
    expect(result.dx).toBe(-4);
    const markers = result.spacings.filter((s) => s.orientation === 'horizontal');
    expect(markers).toContainEqual(expect.objectContaining({ from: 280, to: 360 }));
    expect(markers).toContainEqual(expect.objectContaining({ from: 100, to: 180 }));
  });

  it('continues a gap vertically', () => {
    const result = snapRect(box(0, 263), [box(0, 0), box(0, 130)], 6);
    // gap 80 (50→130), next at 180+80 = 260
    expect(result.dy).toBe(-3);
  });

  it('ignores boxes outside the row', () => {
    const markers = spacingMarkers(box(200, 500), [box(0, 0), box(400, 0)], 'x');
    expect(markers).toHaveLength(0);
  });
});

describe('alignmentGuides', () => {
  it('merges guides at the same position into one line spanning all boxes', () => {
    const guides = alignmentGuides(box(0, 200), [box(0, 0), box(0, 400)]);
    const left = guides.filter((g) => g.orientation === 'vertical' && g.pos === 0);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ from: 0, to: 450 });
  });
});

describe('quickCreatePosition', () => {
  const source = box(0, 0, 120, 48);
  const size = { width: 120, height: 48 };

  it('places the new box one gap away in each direction, centred', () => {
    expect(quickCreatePosition(source, 'right', size, [])).toEqual({ x: 200, y: 0 });
    expect(quickCreatePosition(source, 'left', size, [])).toEqual({ x: -200, y: 0 });
    expect(quickCreatePosition(source, 'bottom', size, [])).toEqual({ x: 0, y: 128 });
    expect(quickCreatePosition(source, 'top', size, [])).toEqual({ x: 0, y: -128 });
  });

  it('fans out sideways when the default spot is taken', () => {
    const taken = [box(200, 0, 120, 48)];
    const pos = quickCreatePosition(source, 'right', size, taken);
    expect(pos.x).toBe(200);
    expect(pos.y).not.toBe(0);
    // must not overlap the existing box
    expect(Math.abs(pos.y)).toBeGreaterThanOrEqual(48);
  });

  it('keeps fanning out until it finds space', () => {
    const taken = [box(200, 0, 120, 48), box(200, 88, 120, 48)];
    const pos = quickCreatePosition(source, 'right', size, taken);
    expect(pos.y).toBeLessThan(0);
  });
});
