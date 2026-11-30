import { describe, expect, it } from 'vitest';
import { handleId, outlineDepth, parseHandleId, PORT_SPACING, portOffsets, portPoint } from './ports';

describe('portOffsets', () => {
  it('always includes the middle, with an odd count', () => {
    for (const length of [20, 48, 90, 120, 200, 333, 600]) {
      const offsets = portOffsets('process', length);
      expect(offsets.length % 2).toBe(1);
      expect(offsets).toContain(0.5);
    }
  });

  it('adds more points as the side gets longer', () => {
    expect(portOffsets('process', 48)).toEqual([0.5]);
    expect(portOffsets('process', 120)).toEqual([0.25, 0.5, 0.75]);
    expect(portOffsets('process', 400).length).toBeGreaterThan(portOffsets('process', 200).length);
  });

  it('keeps points at least PORT_SPACING apart and away from the corners', () => {
    for (const length of [120, 175, 250, 480]) {
      const xs = [0, ...portOffsets('process', length).map((o) => o * length), length];
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(PORT_SPACING - 0.01);
    }
  });

  it('keeps diamond points to the middle half so neighbouring sides never share a point', () => {
    const offsets = portOffsets('decision', 400);
    expect(offsets.length).toBeGreaterThan(1);
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(0.75);
  });

  it('keeps circle points apart where the top and side arcs meet', () => {
    const size = 300;
    const top = portOffsets('circle', size).map((o) => portPoint('circle', size, size, 'top', o));
    const left = portOffsets('circle', size).map((o) => portPoint('circle', size, size, 'left', o));
    for (const p of top) for (const q of left) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(PORT_SPACING);
  });
});

describe('portPoint', () => {
  it('sits on the side of a rectangle', () => {
    expect(portPoint('process', 120, 60, 'top', 0.25)).toEqual({ x: 30, y: 0 });
    expect(portPoint('process', 120, 60, 'right', 0.5)).toEqual({ x: 120, y: 30 });
  });

  it('follows a diamond outline', () => {
    // Halfway from the top vertex (60,0) to the right vertex (120,40).
    const p = portPoint('decision', 120, 80, 'top', 0.75);
    expect(p.x).toBeCloseTo(90);
    expect(p.y).toBeCloseTo(20);
  });

  it('follows an ellipse outline', () => {
    const w = 200;
    const h = 100;
    const p = portPoint('ellipse', w, h, 'top', 0.25);
    const nx = (p.x - w / 2) / (w / 2);
    const ny = (p.y - h / 2) / (h / 2);
    expect(nx * nx + ny * ny).toBeCloseTo(1);
  });

  it('matches the slanted sides of input/output in the middle', () => {
    expect(outlineDepth('io', 130, 48, 'left')).toBe(8);
    expect(outlineDepth('io', 130, 48, 'right')).toBe(8);
  });

  it('follows the wave on the bottom of a document', () => {
    expect(outlineDepth('document', 120, 60, 'bottom', 0.5)).toBeCloseTo(6);
    expect(outlineDepth('document', 120, 60, 'bottom', 0.75)).toBeCloseTo(12); // crest
    expect(outlineDepth('document', 120, 60, 'bottom', 0.25)).toBeCloseTo(0); // trough
  });
});

describe('handle ids', () => {
  it('uses the plain side name for the middle', () => {
    expect(handleId('s', 'top')).toBe('s-top');
    expect(handleId('t', 'left', 0.5)).toBe('t-left');
  });

  it('round-trips offsets', () => {
    const id = handleId('s', 'bottom', 1 / 3);
    expect(id).toBe('s-bottom@0.3333');
    expect(parseHandleId(id)).toEqual({ kind: 's', side: 'bottom', offset: 0.3333 });
    expect(parseHandleId('t-right')).toEqual({ kind: 't', side: 'right', offset: undefined });
    expect(parseHandleId('nonsense')).toBeNull();
  });
});
