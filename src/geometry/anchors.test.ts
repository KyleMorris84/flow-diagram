import { describe, expect, it } from 'vitest';
import { pickSides } from './anchors';

const box = (x: number, y: number, width = 100, height = 50) => ({ x, y, width, height });

describe('pickSides', () => {
  it('connects right→left when target is to the right', () => {
    expect(pickSides(box(0, 0), box(300, 10))).toEqual({ source: 'right', target: 'left' });
  });

  it('connects left→right when target is to the left', () => {
    expect(pickSides(box(300, 0), box(0, 0))).toEqual({ source: 'left', target: 'right' });
  });

  it('connects bottom→top when target is below', () => {
    expect(pickSides(box(0, 0), box(20, 200))).toEqual({ source: 'bottom', target: 'top' });
  });

  it('connects top→bottom when target is above', () => {
    expect(pickSides(box(0, 300), box(0, 0))).toEqual({ source: 'top', target: 'bottom' });
  });

  it('switches side as the target moves around the source', () => {
    const source = box(0, 0);
    expect(pickSides(source, box(250, 0)).source).toBe('right');
    expect(pickSides(source, box(0, 250)).source).toBe('bottom');
  });

  it('uses gaps rather than centres for wide boxes', () => {
    // A very wide box above a small one: vertically separated, horizontally overlapping.
    expect(pickSides(box(0, 0, 600, 50), box(500, 150))).toEqual({ source: 'bottom', target: 'top' });
  });
});
