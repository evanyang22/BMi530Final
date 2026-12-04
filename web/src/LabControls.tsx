import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { percent, useResource } from './labApi';
import type { CellType, Draft, LabSettings, Method } from './labApi';

const glyphs = {
  chevron: 'm7 10 5 5 5-5',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  play: 'm9 5 11 7-11 7z',
  close: 'm6 6 12 12M18 6 6 18',
  plug: 'M9 3v5m6-5v5M7 8h10v3a5 5 0 0 1-10 0V8zm5 8v5',
  layers: 'm12 3 9 5-9 5-9-5 9-5zm-8 9 8 5 8-5M4 16l8 5 8-5',
} as const;

export function Icon({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg className="lab-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={glyphs[name]} />
    </svg>
  );
}

export function RunButton({ label, progress, disabled, onClick }: {
  label: string; progress: number | undefined; disabled: boolean; onClick: () => void;
}) {
  return (
    <div className="run-action">
      <button className="button-primary glass-control run-button" type="button" disabled={disabled}
        data-running={progress !== undefined || undefined} aria-label={label} onClick={onClick}>
        {progress === undefined ? <><Icon name="play" />Run</> : (
          <span className="run-fill" aria-hidden="true" style={{ inlineSize: `${progress * 100}%` }} />
        )}
      </button>
      <span className="sr-only" role="status">{progress !== undefined && `${label} in progress · ${percent.format(progress)}`}</span>
    </div>
  );
}

export function Message({ children, error = false, onRetry }: {
  children: ReactNode; error?: boolean; onRetry?: () => void;
}) {
  return (
    <div className={`lab-message${error ? ' lab-error' : ''}`} role={error ? 'alert' : 'status'}>
      <span>{children}</span>
      {onRetry && <button className="text-action" type="button" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Sheet({ title, className = '', onClose, children }: {
  title: string; className?: string; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    node.showModal();
    return () => {
      node.close();
      if (trigger?.isConnected && !trigger.closest('[hidden]')) trigger.focus();
      else document.querySelector<HTMLElement>('.workspace-switch [aria-current]')?.focus();
    };
  }, []);

  return (
    <dialog className={`lab-sheet ${className}`} ref={dialog} aria-labelledby="lab-sheet-title" onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}>
      <header className="sheet-heading">
        <h2 id="lab-sheet-title">{title}</h2>
        <button className="icon-button" type="button" aria-label="Close panel" onClick={onClose}><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  );
}

function GeneSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(-1);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setQuery(value.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [open, value]);
  const matches = useResource<string[]>(open && query && query === value.trim()
    ? `/api/genes?q=${encodeURIComponent(query)}` : null);
  const suggestions = matches.data ?? [];
  function choose(symbol: string) {
    onChange(symbol);
    setOpen(false);
    setFocused(-1);
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      setFocused((index) => Math.max(0, Math.min(suggestions.length - 1, index + offset)));
    } else if (event.key === 'Enter' && open && suggestions[focused]) {
      event.preventDefault();
      choose(suggestions[focused]);
    }
  }

  return (
    <div className="gene-field">
      <label htmlFor="lab-gene">Gene symbol</label>
      <input id="lab-gene" type="search" value={value} autoComplete="off" spellCheck={false}
        role="combobox" aria-autocomplete="list" aria-controls="lab-gene-matches"
        aria-expanded={open && suggestions.length > 0}
        aria-activedescendant={open && suggestions[focused] ? `lab-gene-match-${focused}` : undefined}
        onChange={(event) => { onChange(event.currentTarget.value); setOpen(true); setFocused(-1); }}
        onBlur={() => setOpen(false)}
        onKeyDown={keyDown} />
      <ul id="lab-gene-matches" className="gene-matches" role="listbox" aria-label="Matching genes" hidden={!open || !suggestions.length}>
        {suggestions.map((symbol, index) => (
          <li key={symbol} id={`lab-gene-match-${index}`} role="option" aria-selected={focused === index}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(symbol)}>
            {symbol}
          </li>
        ))}
      </ul>
      {open && matches.error && <small role="status">{matches.error} You can still enter a gene symbol.</small>}
    </div>
  );
}

export function ExperimentFields({ draft, cells, settings, regionLabel, geneLabel, onChange }: {
  draft: Draft;
  cells: CellType[];
  settings: LabSettings;
  regionLabel?: string;
  geneLabel?: string;
  onChange: (draft: Draft) => void;
}) {
  function update<K extends keyof Draft>(field: K, value: Draft[K]) {
    onChange({ ...draft, [field]: value });
  }

  function offset(field: 'upstream' | 'downstream', label: string) {
    return <label>{label}
      <input type="number" value={draft[field]} step="1"
        onChange={(event) => update(field, Number.isFinite(event.currentTarget.valueAsNumber) ? event.currentTarget.valueAsNumber : '')} />
    </label>;
  }

  return (
    <div className="experiment-fields">
      <fieldset className="experiment-group">
        <legend>Target</legend>
        <div className="experiment-grid">
          <GeneSearch value={draft.gene} onChange={(value) => update('gene', value)} />
          <label>Cell type
            <select value={draft.cell} onChange={(event) => update('cell', event.currentTarget.value)}>
              {!cells.some((cell) => cell.ontology_curie === draft.cell) && (
                <option value={draft.cell}>{cells.length ? 'Choose a cell type' : 'Connect to load cell types'}</option>
              )}
              {cells.map((cell) => <option key={cell.ontology_curie} value={cell.ontology_curie}>{cell.biosample_name}</option>)}
            </select>
          </label>
          <label>Context window
            <select value={draft.window} onChange={(event) => update('window', event.currentTarget.value)}>
              {Object.keys(settings.windows).map((window) => <option key={window}>{window}</option>)}
            </select>
          </label>
          <div className="gene-coordinates">
            <span>Gene locus</span>
            <strong>{geneLabel ?? '—'}</strong>
          </div>
        </div>
      </fieldset>
      <fieldset className="experiment-group">
        <legend>Perturbation</legend>
        <div className="experiment-grid">
          <label>Region
            <select value={draft.preset} onChange={(event) => {
              const preset = event.currentTarget.value as Draft['preset'];
              onChange({ ...draft, preset, coordinates: draft.coordinates || (preset === 'custom' ? regionLabel || '' : '') });
            }}>
              <option value="tss">Relative to TSS</option>
              <option value="gene">Gene body</option>
              <option value="custom">Custom coordinates</option>
            </select>
          </label>
          <label>Method
            <select value={draft.perturbation}
              onChange={(event) => update('perturbation', event.currentTarget.value as Method)}>
              {Object.entries(settings.perturbations).map(([value, label]) => (
                <option key={value} value={value}>{value === 'gc_shuffle' ? 'GC shuffle' : label}</option>
              ))}
            </select>
          </label>
          {draft.preset === 'tss' && <>
            {offset('upstream', 'Upstream (bp)')}{offset('downstream', 'Downstream (bp)')}
          </>}
          {draft.preset === 'custom' && <label className="custom-coordinates">Chromosome:start–end
            <input value={draft.coordinates} spellCheck={false} aria-describedby="lab-coordinate-format"
              onChange={(event) => update('coordinates', event.currentTarget.value)} />
            <small id="lab-coordinate-format">1-based, inclusive</small>
          </label>}
        </div>
      </fieldset>
    </div>
  );
}
