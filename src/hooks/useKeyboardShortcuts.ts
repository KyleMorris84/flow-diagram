import { useEffect } from 'react';
import { useDiagram } from '../store/diagramStore';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Global shortcuts. Ignored while typing in a box or any other text field. */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        // Holding Alt temporarily turns off snapping. Prevent the browser menu-bar focus.
        e.preventDefault();
        useDiagram.getState().setSnapDisabled(true);
        return;
      }
      if (isTypingTarget(e.target)) return;

      const state = useDiagram.getState();
      if (state.exportOpen) return; // the dialog handles its own keys
      if (state.editingId || state.editingEdgeId) {
        // Something is in edit mode but its editor lost focus (e.g. a key arrived before it
        // could focus): give focus back so the keystroke lands in the text, not a shortcut.
        const editor = document.querySelector<HTMLElement>('.inline-editor');
        if (e.key === 'Escape' || !editor) {
          state.stopEditing();
          state.stopEditingLabel();
        } else editor.focus();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && e.shiftKey && key === 'e') {
        e.preventDefault();
        state.setExportOpen(true);
      } else if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undo();
      } else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        state.redo();
      } else if (mod && key === 'c') {
        state.copySelected();
      } else if (mod && key === 'v') {
        e.preventDefault();
        state.paste();
      } else if (mod && key === 'd') {
        e.preventDefault();
        state.duplicateSelected();
      } else if (mod && key === 'a') {
        e.preventDefault();
        state.selectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        state.deleteSelected();
      } else if (e.key === 'Escape') {
        state.clearSelection();
      } else if (!mod && !e.altKey) {
        // Enter/F2 edits the selected box or arrow label; typing replaces its text.
        const nodes = state.nodes.filter((n) => n.selected);
        const edges = state.edges.filter((ed) => ed.selected);
        const start =
          nodes.length === 1 && edges.length === 0
            ? (text?: string) => state.startEditing(nodes[0].id, text)
            : nodes.length === 0 && edges.length === 1
              ? (text?: string) => state.startEditingLabel(edges[0].id, text)
              : null;
        if (!start) return;
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          start();
        } else if (e.key.length === 1 && e.key !== ' ') {
          e.preventDefault();
          start(e.key);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') useDiagram.getState().setSnapDisabled(false);
    };
    const onBlur = () => useDiagram.getState().setSnapDisabled(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
}
