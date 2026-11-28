import { useCallback, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useDiagram } from '../store/diagramStore';

interface Props {
  /** Read once when editing starts (from the store, not props: see below). */
  initialText: () => string;
  onInput: (text: string) => void;
  onDone: () => void;
  className?: string;
  style?: CSSProperties;
  ariaLabel: string;
  /** Receives the element too, e.g. so the caller can measure it. */
  measureRef?: (el: HTMLElement | null) => void;
}

/**
 * Plain-text, multi-line inline editor used for box text and arrow labels.
 * Esc / Ctrl+Enter / clicking away finishes; Enter adds a line.
 */
export default function InlineEditor({ initialText, onInput, onDone, className, style, ariaLabel, measureRef }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const caretAtEnd = useDiagram((s) => s.caretAtEnd);
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el;
      measureRef?.(el);
    },
    [measureRef],
  );

  // Uncontrolled after mount so React never moves the caret while typing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Read from the store, not props: React Flow hands nodes/edges their data a
    // render late, which would miss a key typed to start editing.
    el.innerText = initialText();

    const focus = () => {
      el.focus();
      if (document.activeElement !== el) return false;
      const range = document.createRange();
      range.selectNodeContents(el);
      // Typing on a selected item puts the caret after the typed key; otherwise
      // select everything so typing replaces the text.
      if (caretAtEnd) range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return true;
    };

    // React Flow keeps brand-new nodes hidden until it has measured them, and
    // hidden elements can't take focus, so retry for a few frames.
    let frame = 0;
    let attempts = 0;
    const retry = () => {
      if (focus() || ++attempts > 10) return;
      frame = requestAnimationFrame(retry);
    };
    retry();
    return () => cancelAnimationFrame(frame);
    // Runs once per edit session.
  }, []);

  return (
    <div
      ref={setRefs}
      className={`${className ?? ''} inline-editor nodrag nopan nowheel`}
      style={style}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      // Diagram labels are short and full of names/jargon: no squiggles or auto-fixes.
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
      role="textbox"
      aria-multiline="true"
      aria-label={ariaLabel}
      onInput={(e) => onInput(e.currentTarget.innerText.replace(/\n$/, ''))}
      onBlur={onDone}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
