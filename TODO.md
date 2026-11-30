# TODO

Backlog after the MVP. Grouped by theme, roughly in the order they unblock each other
(see [Suggested order](#suggested-order)). Each item lists open questions to settle before starting.

## Sizing

Rough T-shirt sizes for one developer, including tests and polish. Treat them as relative, not as estimates.

| Size | Rough effort |
|---|---|
| XS | Under half a day |
| S | 1–2 days |
| M | 3–5 days |
| L | 1–2 weeks |
| XL | 3+ weeks |

| # | Item | Size | Why |
|---|---|---|---|
| 1 | Styling options | **L** | Many properties plus a new properties panel, multi-select editing, defaults and data migration (line heads replace the double-headed toggle) |
| 2 | Perimeter connection points | **M** | Data model change and outline maths for every shape; the router already accepts arbitrary points |
| 3 | Save / load local file | **M** | File System Access API with download fallback, unsaved-changes tracking, versioned format and migrations |
| 4 | Export as image | **S** | Off-the-shelf rendering; the work is options (scale, selection, background) and making shapes/arrows/labels render faithfully |
| 5 | Image nodes | **M** | Insert / paste / drop, aspect-locked resizing, and a decision on embedding vs referencing (file size) |
| 6 | Google Drive | **L** | OAuth, hosting on a fixed domain, Picker, auto-save with conflict detection; also introduces sign-in |
| 7 | Recent files | **S** | IndexedDB list of file handles / Drive IDs plus a start screen. Local files only would be XS–S |
| 8 | Sharing | **L** | Needs storage, identity and permissions, plus an infosec review. **XL** if it needs our own backend rather than Drive sharing |
| 9 | Co-working | **XL** | CRDT sync, real-time server, presence, per-user undo replacing the current history, offline merge |
| 10 | AireBlocks tab | **M** | Library panel and branded node types, assuming brand assets are supplied. **L** if nodes link to live AireBlocks config; **XL** with conversion to real config files |
| 11 | Arrange and view | **S** | Z-order commands plus a manual light/dark toggle; both are small, self-contained changes |
| 12 | AI generation and chat | **L** | An AI-friendly file format is cheap once 3 exists; describe-to-diagram and a built-in chatbot need an LLM backend, prompting and an infosec review |

---

## 1. Styling options · **L**

- [ ] **Properties panel**: a contextual panel/toolbar for the current selection, works on multiple items at once
- [ ] **Shape fill colour**, with a curated palette that looks good in light and dark mode, plus a custom picker
- [ ] **Shape border**: colour, width, style (solid / dashed / dotted), none
- [ ] **Transparency / opacity**: fill and whole-item
  - Quick toggle between an opaque box and a transparent one (no fill, outline only)
- [ ] **Text styling**: size, bold / italic / underline, colour
  - Horizontal alignment: left / centre / right
  - Vertical alignment: top / middle / bottom
  - Applies to box text and arrow labels alike
- [ ] **Inline formatting while typing**: wrap text in backticks (`` `like this` ``) for a monospace font
- [ ] **Markdown styling** in text: `**bold**`, `*italic*`, `` `code` ``, lists, maybe links
  - Edit as Markdown source, show it rendered; decide what happens to the markers when the box isn't being edited
- [ ] **Line styling**: colour, stroke width, solid / dashed / dotted
- [ ] **Line head types** for each end: arrow, none (later maybe open arrow, diamond, circle)
  - Replaces the current double-headed toggle with per-end choices; migrate existing `doubleHeaded` arrows
- [ ] **Label styling** on arrows (reuse text styling), including **text size** of arrow labels
- [ ] Copy / paste style (format painter), and "set as default style for new items"
- [ ] Undo groups and persistence for every style change; old diagrams load with defaults

**Questions**
- Free colour picker, or a fixed palette only? A palette keeps diagrams looking consistent.
- Where does the panel live: floating next to the selection (Figma-style) or a fixed side panel (draw.io-style)?
- Should styles be themeable, so a "theme" restyles a whole diagram?
- Full Markdown, or only a small subset (bold, italic, code)? A subset keeps boxes readable and export simpler.

---

## 2. Custom connection points anywhere on the perimeter · **M**

- [ ] Store a locked end as `{ side, offset }` (offset 0–1 along the side) instead of just a side
- [ ] Re-routing an end: drop anywhere on a shape's outline to lock there; show a snap preview dot that follows the outline
- [ ] Snap to the side midpoints and other "nice" positions (e.g. thirds) with the existing snapping feel
- [ ] Follow the real outline for non-rectangles (diamond, ellipse, circle, parallelogram, cylinder, document)
- [ ] Router: accept arbitrary start/end points (it already takes a point + side; check stubs near corners)
- [ ] Migrate existing locked ends (`sourceSide` / `targetSide`) to offset 0.5

**Questions**
- Should points stay put proportionally when a shape is resized (offset %) or keep a fixed distance from a corner?
- Any limit on several arrows sharing one point, or should they fan out automatically?

---

## 3. Save to / load from a local file · **M**

- [ ] Define a versioned file format (extend the existing `flow-diagram:v1` JSON), with a schema and validation
  - Keep it simple enough for an AI (or a person) to write by hand: readable ids, positions optional with auto-layout filling them in, styling optional with defaults (see 12)
- [ ] **Save** / **Save as** with the File System Access API (keeps a handle so Ctrl+S saves in place); download as a fallback for other browsers
- [ ] **Open** from file, plus drag-and-drop a file onto the canvas
- [ ] **New** diagram; "unsaved changes" indicator and a warning before discarding them
- [ ] Document title (shown in the tab), editable
- [ ] Migration path for future format versions
- [ ] Keep local auto-save as crash recovery, per document

**Questions**
- File extension and name: `.flow`, `.flow.json`, something AireBlocks-branded?
- Should a saved file also embed a preview image (handy for "recent files" thumbnails)?

---

## 4. Export as an image · **S**

- [x] Export **PNG** (with a scale option, e.g. 1× / 2× / 3×) and **SVG**
- [x] Choose: whole diagram or current selection; with or without background / grid; padding
- [x] Transparent background option (PNG)
- [x] Respect light/dark theme, or force light for exports
- [x] Copy image to clipboard
- [ ] Later: PDF export
- [ ] Later: native SVG (real `<path>`/`<text>` instead of HTML in a `<foreignObject>`), so exports edit cleanly in Inkscape/Illustrator/Office and stay small. Today's SVGs open fine in browsers but carry every computed style inline (~600 KB for a 5-shape diagram)

**Questions**
- Should exports carry an embedded copy of the diagram so they can be re-opened for editing (draw.io does this with PNG metadata)?

---

## 5. Images as a node type · **M**

- [ ] Image node: insert from file, paste from clipboard, drag-and-drop onto the canvas
- [ ] Resize with aspect ratio locked by default; optional caption; connection points like other shapes
- [ ] Storage: embed (data URL) vs reference. Embedding makes files large; consider downscaling/compressing on import
- [ ] Include images in exports, copy/paste and undo

**Questions**
- Size limit per image / per file?
- Once Drive/sharing exists, should images be stored separately (blob storage) and referenced?

---

## 6. Save to Google Drive · **L**

- [ ] Google sign-in (OAuth) with the narrowest Drive scope (`drive.file`, which only sees files this app created/opened)
- [ ] Save / Save as / Open from Drive using the Google Picker
- [ ] Auto-save to Drive with conflict detection (file changed elsewhere)
- [ ] Register as an "Open with" app in Drive (optional)

**Depends on:** 3 (file format)

**Questions**
- This introduces sign-in, which the MVP deliberately avoided. Keep it optional so the app still "just works" without an account?
- Google Drive only, or also OneDrive / SharePoint (common in corporate environments)?
- Hosting: a Google OAuth client needs a fixed domain; where will the app be hosted?

---

## 7. Recent files · **S**

- [ ] "Recent" list on a start screen / File menu: name, location (local / Drive), last opened, thumbnail
- [ ] Local files: store File System Access handles in IndexedDB so they reopen in one click (re-grant permission when needed)
- [ ] Drive files: store file IDs
- [ ] Remove / clear entries; handle files that have moved or been deleted

**Depends on:** 3; Drive entries also depend on 6

---

## 8. Sharing with teammates · **L**

- [ ] Share link with permissions: view / comment / edit
- [ ] Decide the model: Drive-native sharing (if files live in Drive) vs the app's own backend
- [ ] Read-only viewer mode (no editing UI)
- [ ] Optional: comments on shapes/arrows

**Depends on:** 3, and a storage backend (6 or a new service)

**Questions**
- Who can it be shared with: anyone with the link, only the organisation (Aire Logic Google/Microsoft accounts), named people?
- Information security: what kind of content will diagrams hold? This decides hosting, auth and data-retention requirements. Check against company policy before building.

---

## 9. Co-working on a file (real-time collaboration) · **XL**

- [ ] Sync engine: a CRDT (e.g. Yjs) mapped onto nodes/edges, so edits merge without conflicts
- [ ] Real-time transport and persistence: WebSocket server (self-hosted y-websocket / Hocuspocus) or a hosted service (Liveblocks, PartyKit)
- [ ] Presence: live cursors, avatars, who has what selected
- [ ] Per-user undo/redo (undo only your own changes), replacing the current snapshot history
- [ ] Offline edits that merge on reconnect
- [ ] Conflict cases: two people editing the same label, deleting a shape someone else is moving

**Depends on:** 8 (identity and permissions). The largest item on this list; it changes how state and undo work, so it's worth a design spike first.

**Questions**
- Self-host or use a hosted service (cost vs control vs data residency)?
- How many simultaneous editors per file is realistic?

---

## 10. AireBlocks tab · **M**

- [ ] Shape library panel with tabs: "General" (current shapes) and "AireBlocks"
- [ ] AireBlocks node types, each with branded icon, colours and default size:
  - [ ] AireFlow task
  - [ ] AireGlu endpoint
  - [ ] AireForms form
  - [ ] Others to confirm (AireFrame, AireAssert, ...)
- [ ] Optional structured fields per node (e.g. task name, endpoint URL/method, form ID) shown on or under the node
- [ ] Branding: official logos, colours and fonts; light and dark variants
- [ ] Later: link nodes to real AireBlocks config (open the actual flow/endpoint/form, or import a workflow as a diagram)
- [ ] Later: **convert an AireBlocks workflow diagram into real config files** (e.g. AireFlow workflow definitions), the reverse of importing
  - Needs validation first: only diagrams that map to a valid workflow can be exported

**Depends on:** 1 (styling) for colours/borders; ideally the library panel is designed together with 1.

**Questions**
- Where do the brand assets come from (logos, colour codes, usage rules), and are they cleared for this use?
- Which node types matter most, and what does each need to show?
- Should arrows between AireBlocks nodes mean something (e.g. a valid AireFlow transition), with validation?
- For config export: which config formats and versions, and is the output a starting point to edit or deployable as is?

---

## 11. Arrange and view · **S**

- [ ] **Bring forward / send backward** (plus bring to front / send to back) for overlapping items, from the context menu and keyboard shortcuts
  - Store a z-order on each node; arrows stay above or below boxes consistently
- [ ] **Manual light / dark toggle** (light / dark / follow system), remembered per browser

**Questions**
- Should arrows have their own z-order, or always draw above shapes?

---

## 12. AI generation and chat · **L**

**Nice to have.**

- [ ] **AI-readable file format**: a simple, documented JSON (the file format from 3) that an AI can read and write reliably
  - Publish the schema and a short example so any AI tool can generate a valid diagram
  - Import tolerates missing positions and styles: auto-layout places the boxes
- [ ] **Describe a diagram and have AI generate it**: text prompt → JSON → diagram on the canvas
- [ ] **First-class chatbot**: a chat panel that can create, edit and explain the current diagram ("add an error path after Validate", "tidy the layout")
  - Changes go through the normal store, so they are undoable as one step
- [ ] Auto-layout for generated diagrams (needed by both of the above)

**Depends on:** 3 (file format); auto-layout helps imported files in general.

**Questions**
- Which AI provider and where does it run (direct from the browser with a key, or via our own backend)?
- Information security: diagram content would be sent to the AI service. Check against company policy before building.
- Could the chatbot also produce AireBlocks diagrams (10) and, later, config?

---

## Suggested order

1. **Save / load file (3)**: the file format underpins Drive, recent files, sharing and co-working.
2. **Export image (4)** and **Arrange and view (11)**: quick, high value, and independent.
3. **Styling (1)**, then **perimeter connection points (2)**: both extend the data model, so do them before files spread widely.
4. **Image nodes (5)**
5. **AireBlocks tab (10)**: builds on styling and the shape library panel.
6. **AI generation and chat (12)**: once the file format is settled; can start with "AI writes the JSON" before a built-in chatbot.
7. **Google Drive (6)** → **Recent files (7)**
8. **Sharing (8)** → **Co-working (9)**: need hosting, auth and an infosec review first.
