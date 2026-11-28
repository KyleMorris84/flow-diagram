import { useEffect, useRef, useState } from 'react';
import {
  canExport,
  copyPngToClipboard,
  DEFAULT_EXPORT_OPTIONS,
  downloadBlob,
  exportDiagram,
  type ExportOptions,
} from '../export/exportImage';
import { useDiagram } from '../store/diagramStore';

const OPTIONS_KEY = 'flow-diagram:export-options';
const SCALES = [1, 2, 3];

function loadOptions(): ExportOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}');
    return { ...DEFAULT_EXPORT_OPTIONS, ...saved, scope: DEFAULT_EXPORT_OPTIONS.scope };
  } catch {
    return DEFAULT_EXPORT_OPTIONS;
  }
}

function saveOptions({ scope: _scope, ...rest }: ExportOptions) {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(rest));
  } catch {
    // Not remembering the options is fine.
  }
}

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}

function Segmented<T extends string | number>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="dialog-row">
      <span className="dialog-row-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ExportDialog() {
  const open = useDiagram((s) => s.exportOpen);
  if (!open) return null;
  return <ExportDialogBody />;
}

function ExportDialogBody() {
  const close = () => useDiagram.getState().setExportOpen(false);
  const hasSelection = useDiagram((s) => s.nodes.some((n) => n.selected));
  const [options, setOptions] = useState<ExportOptions>(() => ({
    ...loadOptions(),
    // Exporting with something selected most likely means "export this".
    scope: useDiagram.getState().nodes.some((n) => n.selected) ? 'selection' : 'all',
  }));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const update = (patch: Partial<ExportOptions>) =>
    setOptions((prev) => {
      const next = { ...prev, ...patch };
      saveOptions(next);
      return next;
    });

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('.dialog-button.is-primary')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const exportable = canExport(options.scope);
  const isPng = options.format === 'png';

  const run = async (action: 'download' | 'copy') => {
    setBusy(true);
    setMessage(null);
    const opts: ExportOptions = action === 'copy' ? { ...options, format: 'png' } : options;
    try {
      if (action === 'copy') {
        // Start the clipboard write straight away (inside the click) and hand it the image when ready.
        let size = '';
        const png = exportDiagram(opts).then((r) => {
          size = `${r.width} × ${r.height}`;
          return r.blob;
        });
        await copyPngToClipboard(png);
        setMessage({ text: `Copied a ${size} px image to the clipboard.` });
      } else {
        const result = await exportDiagram(opts);
        downloadBlob(result.blob, result.fileName);
        close();
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Export failed.', error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="export-title" ref={dialogRef}>
        <h2 id="export-title">Export as image</h2>

        <Segmented
          label="Format"
          value={options.format}
          options={[
            { value: 'png', label: 'PNG' },
            { value: 'svg', label: 'SVG' },
          ]}
          onChange={(format) => update({ format })}
        />
        <Segmented
          label="Include"
          value={options.scope}
          options={[
            { value: 'all', label: 'Whole diagram' },
            { value: 'selection', label: 'Selection', disabled: !hasSelection },
          ]}
          onChange={(scope) => update({ scope })}
        />
        {isPng && (
          <Segmented
            label="Scale"
            value={options.scale}
            options={SCALES.map((s) => ({ value: s, label: `${s}×` }))}
            onChange={(scale) => update({ scale })}
          />
        )}
        <Segmented
          label="Theme"
          value={options.theme}
          options={[
            { value: 'current', label: 'Current' },
            { value: 'light', label: 'Light' },
          ]}
          onChange={(theme) => update({ theme })}
        />
        <div className="dialog-row">
          <span className="dialog-row-label">Background</span>
          <div className="dialog-checks">
            <label>
              <input
                type="checkbox"
                checked={options.background}
                onChange={(e) => update({ background: e.target.checked })}
              />
              Fill
            </label>
            <label>
              <input
                type="checkbox"
                checked={options.background && options.grid}
                disabled={!options.background}
                onChange={(e) => update({ grid: e.target.checked })}
              />
              Grid
            </label>
          </div>
        </div>
        <div className="dialog-row">
          <label className="dialog-row-label" htmlFor="export-padding">
            Padding
          </label>
          <span>
            <input
              id="export-padding"
              type="number"
              min={0}
              max={400}
              step={4}
              value={options.padding}
              onChange={(e) => update({ padding: Math.min(400, Math.max(0, Number(e.target.value) || 0)) })}
            />{' '}
            px
          </span>
        </div>

        <p className={message?.error ? 'dialog-meta is-error' : 'dialog-meta'} role="status">
          {message?.text ?? (!options.background ? 'Transparent background.' : '')}
        </p>

        <div className="dialog-actions">
          <button type="button" className="dialog-button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="dialog-button"
            onClick={() => run('copy')}
            disabled={busy || !exportable}
            title="Copy as a PNG image"
          >
            Copy
          </button>
          <button
            type="button"
            className="dialog-button is-primary"
            onClick={() => run('download')}
            disabled={busy || !exportable}
          >
            {busy ? 'Exporting…' : 'Download'}
          </button>
        </div>
      </div>
    </div>
  );
}
