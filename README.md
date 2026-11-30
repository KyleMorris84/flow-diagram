# Sketch

A friendly flow-diagram editor. Open it and start drawing: no sign-in, no setup.

## Running

```bash
npm install
npm run dev        # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build for production into `dist/` |
| `npm test` | Unit tests (geometry + store) with Vitest |
| `npm run e2e` | End-to-end tests in Chromium with Playwright (first run: `npx playwright install chromium`) |

## Using it

| Action | How |
|---|---|
| Add a shape | Pick from the toolbar (click, or drag onto the canvas), or right-click → *Add shape here* |
| Change shape | Right-click a shape (or a selection) → *Change shape*. Text, size and arrows are kept |
| Edit text | Double-click a box, press Enter, or just start typing with it selected. Esc / Ctrl+Enter / click away to finish |
| Connect boxes | Hover a shape and drag from a connection dot to another shape. The arrow is **locked** at both ends: to the dot you started from, and to the dot you drop on (or, dropped on the shape's body, the side facing the source) |
| Add a connected box | Hover a shape and click one of the **+** buttons (same shape as the source; a Decision leads to a Process box). Rest on a **+** to pick a different shape |
| Double-headed arrow | Right-click an arrow → *Make double-headed* (and *Make single-headed* to switch back) |
| Label an arrow | Double-click the arrow (or select it and press Enter / start typing). Drag the label to move it |
| Select | Click, Shift/Ctrl+click to add, or drag a box on empty canvas |
| Move / resize | Drag boxes; drag the corner handles of a selected box |
| Pan / zoom | Right-drag (or middle-drag) to pan; scroll wheel or pinch to zoom |
| Turn off snapping | Hold **Alt** while dragging |
| Re-route an arrow end | Select the arrow and drag an end. Drop it on a connection dot to **lock** it to that side (filled end handle); drop it on the middle of a shape to make it automatic again. Right-click → *Reset connection points* unlocks both ends |
| Shortcuts | Ctrl+Z / Ctrl+Y undo/redo · Ctrl+C / Ctrl+V copy/paste · Ctrl+D duplicate · Ctrl+A select all · Delete |

Diagrams auto-save to this browser's local storage.

## How it's built

React + TypeScript + Vite, on top of [React Flow](https://reactflow.dev) (`@xyflow/react` v12).

- `src/store/diagramStore.ts`: all diagram state and actions (zustand), undo history, snapping and arrow anchoring
- `src/geometry/`: pure, unit-tested maths for shapes (outlines, sizing to fit text), arrow routing (orthogonal paths that go around the shapes they connect), anchor sides, alignment guides, equal spacing and quick-create placement
- `src/components/`: canvas wiring, the box node, the arrow edge, guides overlay, toolbar and context menu
- `src/styles/app.css`: design tokens (light + dark) and all styling
