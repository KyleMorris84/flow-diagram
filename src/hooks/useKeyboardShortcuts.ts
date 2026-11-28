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
      if (state.editingId) {
        // A box is in edit mode but its editor lost focus (e.g. a key arrived before it
        // could focus): give focus back so the keystroke lands in the text, not a shortcut.
        const editor = document.querySelector<HTMLElement>('.box-editor');
        if (e.key === 'Escape' || !editor) state.stopEditing();
        else editor.focus();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z' && !e.shiftKey) {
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
        const selected = state.nodes.filter((n) => n.selected);
        if (selected.length !== 1) return;
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          state.startEditing(selected[0].id);
        } else if (e.key.length === 1 && e.key !== ' ') {
          // Start typing on a selected box to replace its text.
          e.preventDefault();
          state.startEditing(selected[0].id, e.key);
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
