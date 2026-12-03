import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { draftError, number, useResource } from './labApi';
import type { CellType, Draft, LabSettings, Method } from './labApi';

const glyphs = {
  sliders: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 5v4m4 6v4',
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

export function Progress({ message, progress }: { message: string; progress: number }) {
  return (
    <div className="lab-progress">
      <progress aria-label="Prediction progress" max={1} value={progress} />
      <span role="status">{message}</span>
    </div>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    node.showModal();
    return () => {
      node.close();
      if (trigger?.isConnected && !trigger.closest('[hidden]')) trigger.focus();
      else document.querySelector<HTMLElement>('#work-area:not([hidden]) .advanced-trigger')?.focus();
    };
  }, []);

  return (
    <dialog className="lab-sheet" ref={dialog} aria-labelledby="lab-sheet-title" onCancel={(event) => {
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
    ? `/api/genes?mode=live&q=${encodeURIComponent(query)}` : null);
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

const methodHints: Record<Method, string> = {
  n_mask: 'Replace the selected bases with N.',
  gc_shuffle: 'Reorder bases while keeping the count of each letter.',
  dinucleotide_shuffle: 'Reorder bases while keeping the count of each two-letter pair.',
};

export function AdvancedSettings({ draft, cells, settings, regionLabel, geneLabel, onApply, onClose }: {
  draft: Draft;
  cells: CellType[];
  settings: LabSettings;
  regionLabel?: string;
  geneLabel?: string;
  onApply: (draft: Draft) => void;
  onClose: () => void;
}) {
  const [edit, setEdit] = useState({ ...draft, coordinates: draft.coordinates || regionLabel || '' });
  const [error, setError] = useState('');
  function update<K extends keyof Draft>(field: K, value: Draft[K]) {
    setEdit((prior) => ({ ...prior, [field]: value }));
    setError('');
  }
  function numeric(field: 'upstream' | 'downstream' | 'replicates' | 'seed', label: string, min?: number, max?: number) {
    return (
      <label>{label}
        <input type="number" value={edit[field]} min={min} max={max} step="1" required
          onChange={(event) => update(field, event.currentTarget.value === '' ? '' : event.currentTarget.valueAsNumber)} />
      </label>
    );
  }

  return (
    <Sheet title="Advanced Settings" onClose={onClose}>
      <form className="sheet-form" onSubmit={(event) => {
        event.preventDefault();
        const invalid = draftError(edit, settings);
        if (invalid) setError(invalid);
        else onApply({ ...edit, gene: edit.gene.trim().toUpperCase() });
      }}>
        <fieldset>
          <legend>Target</legend>
          <GeneSearch value={edit.gene} onChange={(value) => update('gene', value)} />
          {geneLabel && edit.gene === draft.gene && <small>{geneLabel}</small>}
          <label>Cell type
            <select value={edit.cell} onChange={(event) => update('cell', event.currentTarget.value)}>
              {!cells.some((cell) => cell.ontology_curie === edit.cell) &&
                <option value={edit.cell}>{cells.length ? 'Choose a cell type' : 'Connect to load cell types'}</option>}
              {cells.map((cell) => <option key={cell.ontology_curie} value={cell.ontology_curie}>
                {cell.biosample_name} · {cell.ontology_curie} ({number.format(cell.n_tracks)} tracks)
              </option>)}
            </select>
          </label>
          <label>Context window
            <select value={edit.window} onChange={(event) => update('window', event.currentTarget.value)}>
              {Object.keys(settings.windows).map((window) => <option key={window}>{window}</option>)}
            </select>
          </label>
        </fieldset>
        <fieldset>
          <legend>Perturbation</legend>
          <label>Method
            <select value={edit.perturbation} onChange={(event) => update('perturbation', event.currentTarget.value as Method)}>
              {Object.entries(settings.perturbations).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <small>{methodHints[edit.perturbation]}</small>
          <label>Region
            <select value={edit.preset} onChange={(event) => update('preset', event.currentTarget.value as Draft['preset'])}>
              <option value="tss">Relative to transcription start</option>
              <option value="gene">Gene body</option>
              <option value="custom">Custom coordinates</option>
            </select>
          </label>
          {edit.preset === 'tss' && <div className="field-pair">{numeric('upstream', 'Upstream (bp)')}{numeric('downstream', 'Downstream (bp)')}</div>}
          {edit.preset === 'custom' && <label>Chromosome:start–end
            <input value={edit.coordinates} required spellCheck={false} aria-describedby="lab-coordinate-format"
              onChange={(event) => update('coordinates', event.currentTarget.value)} />
            <small id="lab-coordinate-format">1-based, inclusive</small>
          </label>}
          {edit.perturbation !== 'n_mask' && <div className="field-pair">
            {numeric('replicates', 'Shuffle replicates', 1, settings.maxReplicates)}
            {numeric('seed', 'Random seed', 0)}
          </div>}
        </fieldset>
        {error && <Message error>{error}</Message>}
        <footer className="sheet-actions"><button className="button-primary" type="submit">Apply Settings<Icon name="arrow" /></button></footer>
      </form>
    </Sheet>
  );
}
