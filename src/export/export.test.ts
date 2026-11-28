import { describe, expect, it } from 'vitest';
import { parseUnicodeRange, rangeCoversAny, weightMatches } from './fonts';
import { addSvgBackground, backgroundMarkup, svgFromDataUrl, svgToDataUrl } from './svgBackground';

describe('svg background', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><foreignObject/></svg>';

  it('leaves the SVG alone when there is no background', () => {
    expect(addSvgBackground(svg, {})).toBe(svg);
  });

  it('puts the fill first inside the root element, behind the content', () => {
    const out = addSvgBackground(svg, { color: '#fff' });
    expect(out).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100%" height="100%" fill="#fff"/><foreignObject/></svg>',
    );
  });

  it('aligns grid dots with the canvas grid points', () => {
    // Flow origin at (30, 45) in the image, gap 20: tiles start half a gap before a grid point.
    const out = backgroundMarkup({ grid: { color: '#ccc', gap: 20, radius: 0.7, originX: 30, originY: 45 } });
    expect(out).toContain('x="0" y="15"');
    expect(out).toContain('<circle cx="10" cy="10" r="0.7" fill="#ccc"/>');
  });

  it('round-trips SVG data URLs', () => {
    expect(svgFromDataUrl(svgToDataUrl(svg))).toBe(svg);
    expect(() => svgFromDataUrl('data:image/png;base64,xx')).toThrow();
  });
});

describe('font subsetting', () => {
  it('parses unicode-range values', () => {
    expect(parseUnicodeRange('U+0000-00FF, U+0131, U+4??')).toEqual([
      [0, 0xff],
      [0x131, 0x131],
      [0x400, 0x4ff],
    ]);
  });

  it('keeps only ranges the text uses', () => {
    expect(rangeCoversAny('U+0000-00FF', 'Hello')).toBe(true);
    expect(rangeCoversAny('U+0400-045F', 'Hello')).toBe(false);
    expect(rangeCoversAny('U+0400-045F', 'Привет')).toBe(true);
    expect(rangeCoversAny('', 'anything')).toBe(true);
  });

  it('matches fixed and variable font weights', () => {
    expect(weightMatches('400', 400)).toBe(true);
    expect(weightMatches('600', 400)).toBe(false);
    expect(weightMatches('normal', 400)).toBe(true);
    expect(weightMatches('100 900', 400)).toBe(true);
  });
});
