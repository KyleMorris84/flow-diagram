import { toSvg } from 'html-to-image';
import { useDiagram } from '../store/diagramStore';
import { embeddedFontCss } from './fonts';
import { addSvgBackground, svgFromDataUrl, svgToDataUrl } from './svgBackground';

export type ExportFormat = 'png' | 'svg';

export interface ExportOptions {
  format: ExportFormat;
  /** Whole diagram, or only the selected shapes (and the arrows between them). */
  scope: 'all' | 'selection';
  /** PNG pixel density. */
  scale: number;
  /** Off gives a transparent background. */
  background: boolean;
  /** Dot grid, as on the canvas (only with a background). */
  grid: boolean;
  /** Use the current light/dark theme, or always light. */
  theme: 'current' | 'light';
  /** Space around the diagram, in canvas pixels. */
  padding: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: 'png',
  scope: 'all',
  scale: 2,
  background: true,
  grid: false,
  theme: 'current',
  padding: 24,
};

/** Must match the <Background> in Canvas.tsx. */
const GRID_GAP = 20;
const GRID_DOT_RADIUS = 0.7;
/** Browsers refuse canvases much bigger than this on a side. */
const MAX_CANVAS_SIDE = 16384;

/** Elements that are editing UI, never part of an image. */
const CHROME_SELECTOR = [
  '.react-flow__handle',
  '.react-flow__resize-control',
  '.react-flow__edgeupdater',
  '.react-flow__connectionline',
  '.react-flow__node-toolbar',
  '.guides',
].join(',');

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Canvas-space box around the given elements (shapes, arrow paths, labels). */
function measure(elements: Element[], viewport: HTMLElement, zoom: number): Bounds | null {
  const origin = viewport.getBoundingClientRect();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    minX = Math.min(minX, (r.left - origin.left) / zoom);
    minY = Math.min(minY, (r.top - origin.top) / zoom);
    maxX = Math.max(maxX, (r.right - origin.left) / zoom);
    maxY = Math.max(maxY, (r.bottom - origin.top) / zoom);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Whether the export would contain anything for this scope. */
export function canExport(scope: ExportOptions['scope']): boolean {
  const { nodes } = useDiagram.getState();
  return scope === 'all' ? nodes.length > 0 : nodes.some((n) => n.selected);
}

export interface ExportResult {
  blob: Blob;
  width: number;
  height: number;
  fileName: string;
}

/**
 * Renders the diagram (or the selection) as a PNG or SVG.
 *
 * html-to-image copies the live canvas into an SVG with every computed style
 * inlined, so shapes, arrows and labels look exactly as on screen. Selection,
 * hover and editing UI are cleared for a frame while that happens, and put back
 * afterwards. The background and grid are added to the SVG separately so they
 * cover the whole image, and PNGs are rasterised from that SVG.
 */
export async function exportDiagram(options: ExportOptions): Promise<ExportResult> {
  const flow = document.querySelector<HTMLElement>('.react-flow');
  const viewport = flow?.querySelector<HTMLElement>('.react-flow__viewport');
  if (!flow || !viewport) throw new Error('The canvas is not ready.');

  const store = useDiagram.getState();
  const nodeIds = new Set(store.nodes.filter((n) => options.scope === 'all' || n.selected).map((n) => n.id));
  if (nodeIds.size === 0) throw new Error(options.scope === 'all' ? 'The diagram is empty.' : 'Nothing is selected.');
  const edgeIds = new Set(store.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target)).map((e) => e.id));
  const texts = [
    ...store.nodes.filter((n) => nodeIds.has(n.id)).map((n) => n.data.text),
    ...store.edges.filter((e) => edgeIds.has(e.id)).map((e) => e.data?.label ?? ''),
  ].join('');

  // Put the canvas into a clean state: no editor, hover buttons or selection.
  if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) {
    document.activeElement.blur();
  }
  store.stopEditing();
  store.stopEditingLabel();
  store.setHoveredId(null);
  const { nodes: selectedBefore, edges: edgesBefore } = useDiagram.getState();
  const selectedNodes = new Set(selectedBefore.filter((n) => n.selected).map((n) => n.id));
  const selectedEdges = new Set(edgesBefore.filter((e) => e.selected).map((e) => e.id));
  useDiagram.getState().clearSelection();

  const classes = ['is-exporting', ...(options.theme === 'light' ? ['theme-light'] : []), ...(options.background ? [] : ['export-transparent'])];
  flow.classList.add(...classes);

  try {
    await nextFrame();
    await nextFrame();

    const included = (el: Element): boolean => {
      if (el.matches(CHROME_SELECTOR)) return false;
      if (el.classList.contains('react-flow__node')) return nodeIds.has((el as HTMLElement).dataset.id ?? '');
      if (el.classList.contains('react-flow__edge')) return edgeIds.has(el.getAttribute('data-id') ?? '');
      if (el.classList.contains('edge-label')) return edgeIds.has((el as HTMLElement).dataset.edgeId ?? '');
      return true;
    };

    const zoom = new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a || 1;
    const parts = [
      ...viewport.querySelectorAll('.react-flow__node'),
      ...viewport.querySelectorAll('.react-flow__edge-path'),
      ...viewport.querySelectorAll('.edge-label'),
    ].filter((el) => included(el.closest('.react-flow__node, .react-flow__edge, .edge-label') ?? el));
    const bounds = measure(parts, viewport, zoom);
    if (!bounds) throw new Error('Nothing to export.');

    const pad = Math.max(0, options.padding);
    const width = Math.ceil(bounds.width + pad * 2);
    const height = Math.ceil(bounds.height + pad * 2);
    const originX = Math.round(pad - bounds.x);
    const originY = Math.round(pad - bounds.y);

    const tokens = getComputedStyle(flow);
    const fontFamily = tokens.getPropertyValue('--font').split(',')[0].replace(/["']/g, '').trim();
    const fontEmbedCSS = await embeddedFontCss(fontFamily, [400], texts || 'A');

    const dataUrl = await toSvg(viewport, {
      width,
      height,
      fontEmbedCSS,
      // Draw at 100% zoom, shifted so the diagram's top-left sits `pad` in from the corner.
      style: { width: `${width}px`, height: `${height}px`, transform: `translate(${originX}px, ${originY}px)` },
      filter: (node) => !(node instanceof Element) || included(node),
    });

    let svg = svgFromDataUrl(dataUrl);
    if (options.background) {
      svg = addSvgBackground(svg, {
        color: tokens.getPropertyValue('--bg').trim(),
        grid: options.grid
          ? { color: tokens.getPropertyValue('--dot').trim(), gap: GRID_GAP, radius: GRID_DOT_RADIUS, originX, originY }
          : undefined,
      });
    }

    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-');
    const fileName = `diagram ${stamp}.${options.format}`;
    if (options.format === 'svg') {
      return { blob: new Blob([svg], { type: 'image/svg+xml' }), width, height, fileName };
    }
    const blob = await rasterise(svg, width, height, options.scale);
    return { blob, width: Math.round(width * options.scale), height: Math.round(height * options.scale), fileName };
  } finally {
    flow.classList.remove(...classes);
    useDiagram.setState((s) => ({
      nodes: s.nodes.map((n) => (selectedNodes.has(n.id) ? { ...n, selected: true } : n)),
      edges: s.edges.map((e) => (selectedEdges.has(e.id) ? { ...e, selected: true } : e)),
    }));
  }
}

async function rasterise(svg: string, width: number, height: number, scale: number): Promise<Blob> {
  const ratio = Math.min(scale, MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height);
  const img = new Image();
  img.decoding = 'sync';
  img.src = svgToDataUrl(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create an image.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create an image.'))), 'image/png'),
  );
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copies a PNG to the clipboard. Takes a promise so Safari keeps the user gesture while it renders. */
export async function copyPngToClipboard(png: Promise<Blob>): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('This browser cannot copy images to the clipboard.');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
