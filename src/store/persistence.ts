import type { BoxNode, FlowEdge, Snapshot } from './diagramStore';

export const STORAGE_KEY = 'flow-diagram:v1';
const SAVE_DELAY_MS = 300;

interface StoredDiagram {
  version: 1;
  nodes: BoxNode[];
  edges: FlowEdge[];
}

function isStoredDiagram(value: unknown): value is StoredDiagram {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<StoredDiagram>;
  return (
    v.version === 1 &&
    Array.isArray(v.nodes) &&
    Array.isArray(v.edges) &&
    v.nodes.every((n) => typeof n?.id === 'string' && typeof n.position?.x === 'number' && typeof n.data?.text === 'string') &&
    v.edges.every((e) => typeof e?.id === 'string' && typeof e.source === 'string' && typeof e.target === 'string')
  );
}

/** Loads the auto-saved diagram, or an empty one if nothing valid is stored. */
export function loadDiagram(): Snapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { nodes: [], edges: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!isStoredDiagram(parsed)) return { nodes: [], edges: [] };
    const ids = new Set(parsed.nodes.map((n) => n.id));
    return {
      nodes: parsed.nodes.map((n) => ({ ...n, type: 'box' })),
      edges: parsed.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ ...e, type: 'orthogonal' })),
    };
  } catch {
    return { nodes: [], edges: [] };
  }
}

function save(snapshot: Snapshot) {
  try {
    const stored: StoredDiagram = { version: 1, nodes: snapshot.nodes, edges: snapshot.edges };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage full or unavailable: the diagram still works, it just won't survive a reload.
  }
}

/**
 * Saves the diagram shortly after it changes, and immediately when the page is
 * closed. Returns an unsubscribe function.
 */
export function autoSave(
  subscribe: (listener: (state: Snapshot, prev: Snapshot) => void) => () => void,
  getSnapshot: () => Snapshot,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    save(getSnapshot());
  };
  const unsubscribe = subscribe((state, prev) => {
    if (state.nodes === prev.nodes && state.edges === prev.edges) return;
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DELAY_MS);
  });
  window.addEventListener('beforeunload', flush);
  return () => {
    unsubscribe();
    window.removeEventListener('beforeunload', flush);
    if (timer) flush();
  };
}
