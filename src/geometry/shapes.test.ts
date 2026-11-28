import { describe, expect, it } from 'vitest';
import { quickCreateShape, SHAPE_ORDER, SHAPES, shapeLayout, shapeOutline, textMaxWidth } from './shapes';

describe('shapeLayout', () => {
  it('never goes below the minimum size', () => {
    for (const shape of SHAPE_ORDER) {
      const { width, height } = shapeLayout(shape, { width: 1, height: 1 });
      expect(width).toBeGreaterThanOrEqual(SHAPES[shape].minWidth);
      expect(height).toBeGreaterThanOrEqual(SHAPES[shape].minHeight);
    }
  });

  it('grows a process box by its padding', () => {
    expect(shapeLayout('process', { width: 200, height: 40 })).toMatchObject({ width: 232, height: 64 });
  });

  it('makes a diamond big enough that the text fits inside the outline', () => {
    const text = { width: 140, height: 40 };
    const { width, height } = shapeLayout('decision', text);
    // A w×h text block fits in a diamond when w/W + h/H ≤ 1.
    expect(text.width / width + text.height / height).toBeLessThanOrEqual(1);
  });

  it('makes an ellipse big enough that the text corners fit inside', () => {
    const text = { width: 160, height: 60 };
    const { width, height } = shapeLayout('ellipse', text);
    const x = text.width / 2 / (width / 2);
    const y = text.height / 2 / (height / 2);
    expect(x * x + y * y).toBeLessThanOrEqual(1);
  });

  it('keeps circles square', () => {
    const { width, height } = shapeLayout('circle', { width: 100, height: 20 });
    expect(width).toBe(height);
  });

  it('keeps a resized width and only grows taller', () => {
    expect(shapeLayout('process', { width: 100, height: 200 }, { fixedWidth: 150, minHeight: 60 })).toMatchObject({
      width: 150,
      height: 224,
    });
  });

  it('narrows the text to fit inside a resized shape', () => {
    expect(textMaxWidth('process', 200)).toBe(168);
    expect(textMaxWidth('decision', 200)).toBe(90);
  });
});

describe('shapeOutline', () => {
  it('draws every shape except text', () => {
    for (const shape of SHAPE_ORDER) {
      const outline = shapeOutline(shape, 120, 60);
      if (shape === 'text') expect(outline).toBeNull();
      else expect(outline?.body).toMatch(/^M/);
    }
  });
});

describe('quickCreateShape', () => {
  it('copies the source shape, except decisions lead to a process box', () => {
    expect(quickCreateShape('terminator')).toBe('terminator');
    expect(quickCreateShape('database')).toBe('database');
    expect(quickCreateShape('decision')).toBe('process');
  });
});
