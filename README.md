# Flow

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
| Connect boxes | Hover a box, drag from a connection point and drop anywhere on another box |
| Add a connected box | Hover a shape and click one of the **+** buttons (same shape as the source; a Decision leads to a Process box) |
| Select | Click, Shift/Ctrl+click to add, or drag a box on empty canvas |
| Move / resize | Drag boxes; drag the corner handles of a selected box |
| Pan / zoom | Right-drag (or middle-drag) to pan; scroll wheel or pinch to zoom |
| Turn off snapping | Hold **Alt** while dragging |
| Re-route an arrow end | Select the arrow, drag an end onto another box |
| Shortcuts | Ctrl+Z / Ctrl+Y undo/redo · Ctrl+C / Ctrl+V copy/paste · Ctrl+D duplicate · Ctrl+A select all · Delete |

Diagrams auto-save to this browser's local storage.

## How it's built

React + TypeScript + Vite, on top of [React Flow](https://reactflow.dev) (`@xyflow/react` v12).

- `src/store/diagramStore.ts`: all diagram state and actions (zustand), undo history, snapping and arrow anchoring
- `src/geometry/`: pure, unit-tested maths for shapes (outlines, sizing to fit text), anchor sides, alignment guides, equal spacing and quick-create placement
- `src/components/`: canvas wiring, the box node, the arrow edge, guides overlay, toolbar and context menu
- `src/styles/app.css`: design tokens (light + dark) and all styling
