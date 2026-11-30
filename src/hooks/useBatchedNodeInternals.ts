import { useUpdateNodeInternals } from '@xyflow/react';
import { useCallback } from 'react';

type Update = ReturnType<typeof useUpdateNodeInternals>;

const pending = new Set<string>();
let scheduled = false;
let latestUpdate: Update | null = null;

/**
 * Like React Flow's useUpdateNodeInternals, but requests made in the same tick
 * are merged into one call. Each call re-measures nodes and sends one store
 * update, which every node and arrow reacts to; without batching, opening a
 * diagram of N boxes sends N updates in a row. The flush runs as a microtask,
 * so it still happens before the browser paints.
 *
 * The queue is shared by the whole app, which has one canvas.
 */
export function useBatchedNodeInternals(): (id: string) => void {
  const update = useUpdateNodeInternals();
  return useCallback(
    (id: string) => {
      pending.add(id);
      latestUpdate = update;
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        const ids = [...pending];
        pending.clear();
        latestUpdate?.(ids);
      });
    },
    [update],
  );
}
