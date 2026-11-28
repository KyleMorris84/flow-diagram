import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SHAPE_ORDER, SHAPES, type ShapeType } from '../geometry/shapes';
import ShapeIcon from './ShapeIcon';

export interface MenuItem {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

/** A labelled grid of shape buttons inside the menu. */
export interface ShapePickerEntry {
  kind: 'shapes';
  label: string;
  current?: ShapeType;
  onPick: (shape: ShapeType) => void;
}

export type MenuEntry = MenuItem | ShapePickerEntry;

interface Props {
  x: number;
  y: number;
  items: MenuEntry[];
  onClose: () => void;
}

export default function ContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPosition({
      left: Math.min(x, window.innerWidth - width - 8),
      top: Math.min(y, window.innerHeight - height - 8),
    });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('wheel', onClose, { passive: true });
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('wheel', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={position}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) =>
        'kind' in item ? (
          <div key={item.label} className="menu-shapes" role="group" aria-label={item.label}>
            <div className="menu-caption">{item.label}</div>
            <div className="menu-shape-grid">
              {SHAPE_ORDER.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  role="menuitem"
                  className={shape === item.current ? 'menu-shape is-current' : 'menu-shape'}
                  title={SHAPES[shape].label}
                  aria-label={SHAPES[shape].label}
                  onClick={() => {
                    onClose();
                    item.onPick(shape);
                  }}
                >
                  <ShapeIcon shape={shape} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.danger ? 'menu-item is-danger' : 'menu-item'}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
