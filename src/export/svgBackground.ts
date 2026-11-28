export interface SvgBackground {
  /** Fill colour behind the diagram; omit for a transparent background. */
  color?: string;
  /** Dot grid drawn over the fill, matching the canvas. */
  grid?: {
    color: string;
    gap: number;
    radius: number;
    /** Where the flow origin lands in the image, so dots line up with the canvas. */
    originX: number;
    originY: number;
  };
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** SVG markup for a background fill and/or dot grid, to go first inside the root <svg>. */
export function backgroundMarkup({ color, grid }: SvgBackground): string {
  let out = '';
  if (color) out += `<rect width="100%" height="100%" fill="${color}"/>`;
  if (grid) {
    const { gap, radius } = grid;
    // Each tile has its dot in the middle, so a tile starts half a gap before a grid point.
    const x = mod(grid.originX - gap / 2, gap);
    const y = mod(grid.originY - gap / 2, gap);
    out +=
      `<defs><pattern id="export-grid" patternUnits="userSpaceOnUse" x="${x}" y="${y}" width="${gap}" height="${gap}">` +
      `<circle cx="${gap / 2}" cy="${gap / 2}" r="${radius}" fill="${grid.color}"/></pattern></defs>` +
      `<rect width="100%" height="100%" fill="url(#export-grid)"/>`;
  }
  return out;
}

/** Inserts a background behind everything else in an SVG document string. */
export function addSvgBackground(svg: string, background: SvgBackground): string {
  const markup = backgroundMarkup(background);
  if (!markup) return svg;
  return svg.replace(/<svg\b[^>]*>/, (open) => open + markup);
}

const SVG_DATA_PREFIX = 'data:image/svg+xml;charset=utf-8,';

export function svgFromDataUrl(url: string): string {
  if (!url.startsWith(SVG_DATA_PREFIX)) throw new Error('Unexpected SVG data URL');
  return decodeURIComponent(url.slice(SVG_DATA_PREFIX.length));
}

export function svgToDataUrl(svg: string): string {
  return SVG_DATA_PREFIX + encodeURIComponent(svg);
}
