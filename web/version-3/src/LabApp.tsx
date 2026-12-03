import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { DnaParticleBackground } from './DnaParticleBackground';
import { AdvancedSettings, Icon, Message, Sheet } from './LabControls';
import { SingleRegion } from './SingleRegion';
import { Comparison } from './Comparison';
import { classroomDraft, draftError, experimentInput, number, targetOf, useResource } from './labApi';
import type { CellType, Design, Draft, LabSettings, Workspace } from './labApi';

type Appearance = 'frosted' | 'liquid';
type Panel = 'advanced' | 'connection' | 'appearance';
type Preset = 'near' | 'far' | 'custom';

const destinations = {
  single: { label: 'Single Region', hash: '#work-area' },
  comparison: { label: 'Comparison', hash: '#compare-regions' },
} as const;

function currentWorkspace(): Workspace {
  return location.hash === destinations.comparison.hash ? 'comparison' : 'single';
}

const styles = [
  { id: 'frosted', label: 'Frosted' },
  { id: 'liquid', label: 'Liquid Glass' },
] as const;

function useHeaderFade(workspace: Workspace, ready: boolean) {
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const bar = header.current;
    const title = document.getElementById(`heading-${workspace}`);
    if (!bar || !ready || !title) return;

    const brand = bar.querySelector<HTMLButtonElement>('.brand-mark');
    const controls = Array.from(bar.querySelectorAll<HTMLElement>('.workspace-switch, .header-tools'));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    const update = () => {
      frame = 0;
      const heading = title.getBoundingClientRect();
      const overlap = bar.getBoundingClientRect().bottom - heading.top;
      const fadeDistance = Math.min(150, Math.max(104, heading.height * 1.65));
      const progress = Math.min(1, Math.max(0, overlap / fadeDistance));
      const eased = progress * progress * (3 - 2 * progress);
      const hidden = progress >= 1;
      const collapse = reducedMotion.matches ? Number(hidden) : eased;

      if (hidden && controls.some((control) => control.contains(document.activeElement))) {
        brand?.focus({ preventScroll: true });
      }
      for (const control of controls) control.inert = hidden;
      bar.toggleAttribute('data-compact', hidden);
      bar.style.setProperty('--header-collapse', String(collapse));
    };

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    const observer = new ResizeObserver(schedule);
    observer.observe(bar);
    observer.observe(title);
    window.addEventListener('scroll', schedule, { passive: true });
    reducedMotion.addEventListener('change', schedule);
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      reducedMotion.removeEventListener('change', schedule);
    };
  }, [workspace, ready]);

  return header;
}

export function LabApp() {
  const [workspace, setWorkspace] = useState(currentWorkspace);
  const [visitedComparison, setVisitedComparison] = useState(() => currentWorkspace() === 'comparison');
  const [panel, setPanel] = useState<Panel>();
  const [appearance, setAppearance] = useState<Record<Workspace, Appearance>>({ single: 'frosted', comparison: 'frosted' });
  const [edited, setEdited] = useState<Draft>();
  const [group, setGroup] = useState<Preset>('near');
  const [key, setKey] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const settingsRequest = useResource<LabSettings>('/api/state');
  const settings = settingsRequest.data ?? settingsRequest.previous;
  const shouldConnect = Boolean(key || settings?.hasKey);
  const cells = useResource<CellType[]>(shouldConnect ? '/api/cell-types?mode=live' : null, undefined, key);
  const liveCells = cells.data ?? [];
  const connected = !!cells.data?.length;
  const connectionLabel = connected ? 'AlphaGenome API connected' : 'AlphaGenome API disconnected';
  const draft = edited ?? (settings && classroomDraft(settings, 'near'));
  const cellSelected = !!draft && liveCells.some((cell) => cell.ontology_curie === draft.cell);
  const singleCell = liveCells.find((cell) => cell.ontology_curie === draft?.cell);
  const cellName = singleCell?.biosample_name ?? (draft?.cell === settings?.example.cell ? 'K562' : draft?.cell || 'Choose a cell type');
  const validation = draft && settings ? draftError(draft, settings) : '';
  const designBody = draft && !validation ? JSON.stringify(experimentInput(draft)) : undefined;
  const design = useResource<Design>(designBody ? '/api/design' : null, designBody);
  const material = appearance[workspace];
  const header = useHeaderFade(workspace, Boolean(draft && settings));
  const navigation = useRef(workspace);
  const scrollPositions = useRef<Record<Workspace, number>>({ single: 0, comparison: 0 });

  useEffect(() => {
    const restoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    function syncLocation() {
      const next = currentWorkspace();
      const prior = navigation.current;
      if (next === prior) return;
      scrollPositions.current[prior] = window.scrollY;
      navigation.current = next;
      if (next === 'comparison') setVisitedComparison(true);
      setWorkspace(next);
    }
    window.addEventListener('hashchange', syncLocation);
    window.addEventListener('popstate', syncLocation);
    return () => {
      history.scrollRestoration = restoration;
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener('popstate', syncLocation);
    };
  }, []);

  useEffect(() => {
    if (navigation.current !== workspace) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, scrollPositions.current[workspace]);
    });
    return () => cancelAnimationFrame(frame);
  }, [workspace]);

  useEffect(() => {
    if (connecting && !settingsRequest.loading && !cells.loading && connected) {
      setConnecting(false);
      setKeyInput('');
      setPanel((active) => active === 'connection' ? undefined : active);
    }
  }, [connecting, connected, settingsRequest.loading, cells.loading]);

  function navigate(next: Workspace, focus = false) {
    const prior = navigation.current;
    if (prior === next) return;
    scrollPositions.current[prior] = window.scrollY;
    navigation.current = next;
    history.pushState(null, '', destinations[next].hash);
    if (next === 'comparison') setVisitedComparison(true);
    setWorkspace(next);
    if (focus) requestAnimationFrame(() => document.getElementById(`heading-${next}`)?.focus({ preventScroll: true }));
  }

  function activate(event: MouseEvent<HTMLAnchorElement>, next: Workspace) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(next, event.detail === 0);
  }

  function openConnection() {
    setKeyInput('');
    setConnecting(false);
    setPanel('connection');
  }

  function selectPreset(next: 'near' | 'far') {
    if (!settings) return;
    setGroup(next);
    setEdited(classroomDraft(settings, next));
  }

  function editSharedSetup() {
    navigate('single');
    setPanel('advanced');
  }

  return (
    <>
      <DnaParticleBackground />
      <div className="lab-app" data-material={material} data-workspace={workspace}>
        <a className="lab-skip" href={`#heading-${workspace}`} onClick={(event) => {
          event.preventDefault();
          const heading = document.getElementById(`heading-${workspace}`);
          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView({ block: 'start' });
        }}>Skip to workspace</a>
        <header className="lab-header" ref={header}>
          <div className="lab-brand">
            <button className="brand-mark" type="button" aria-label="Perturbation Lab · Back to top"
              onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>
              <svg aria-hidden="true" width="40" height="39" viewBox="0 0 30 29" fill="none">
                <path d="M2 6.5h8l3 4h15M2 14.5h12l3-4m-3 4h14M2 22.5h16l3-4h7"
                  stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
                <path className="brand-edit" d="M14 14.5h7" strokeWidth="2.4" />
              </svg>
            </button>
            <span className="brand-name">Perturbation Lab</span>
          </div>
          <nav className="workspace-switch glass-control" aria-label="Experiment workspace">
            <span className="switch-thumb" aria-hidden="true" />
            {(['single', 'comparison'] as const).map((name) => (
              <a key={name} href={destinations[name].hash} aria-current={workspace === name ? 'page' : undefined}
                onClick={(event) => activate(event, name)}>{destinations[name].label}</a>
            ))}
          </nav>
          <div className="header-tools">
            <button className="header-tool model-button glass-control" type="button" onClick={openConnection}
              aria-label={`${connectionLabel} · Connection settings`} title={connectionLabel}>
              <Icon name="plug" />
              <i className={connected ? 'status-dot connected' : 'status-dot'} aria-hidden="true" />
            </button>
            <button className="header-tool appearance-button glass-control" type="button" aria-label="Appearance" title="Appearance"
              onClick={() => setPanel('appearance')}><Icon name="layers" /></button>
          </div>
        </header>

        <main className="lab-main">
          {!draft || !settings ? (
            <section className="glass-surface data-card boot-card">
              <h1>Single Region</h1>
              {settingsRequest.error ? <Message error onRetry={settingsRequest.retry}>{settingsRequest.error}</Message>
                : <Message>Loading the experiment setup…</Message>}
            </section>
          ) : <>
            <section id="work-area" className="lab-workspace" hidden={workspace !== 'single'} aria-labelledby="heading-single">
              <header className="workspace-heading">
                <h1 id="heading-single" tabIndex={-1}>Single Region</h1>
              </header>
              <SingleRegion draft={draft} group={group} setGroup={selectPreset} settings={settings}
                cellName={cellName} connected={connected && cellSelected} keyValue={key} design={design} validation={validation}
                onAdvanced={() => setPanel('advanced')} onConnect={connected ? () => setPanel('advanced') : openConnection} />
            </section>
            {visitedComparison && <section id="compare-regions" className="lab-workspace" hidden={workspace !== 'comparison'} aria-labelledby="heading-comparison">
              <header className="workspace-heading">
                <h1 id="heading-comparison" tabIndex={-1}>Compare DNA Regions</h1>
              </header>
              <Comparison target={targetOf(draft)} cellName={cellName} connected={connected && cellSelected} keyValue={key}
                onEdit={editSharedSetup} onConnect={connected ? editSharedSetup : openConnection} />
            </section>}
          </>}
        </main>

        {panel === 'advanced' && draft && settings && (
          <AdvancedSettings draft={draft} cells={liveCells} settings={settings} regionLabel={design.data?.region.label}
            geneLabel={design.data && `${design.data.gene.chrom} · ${design.data.gene.strand === '+' ? 'Forward' : 'Reverse'} strand · TSS ${number.format(design.data.gene.tss + 1)}`}
            onApply={(next) => { setGroup('custom'); setEdited(next); setPanel(undefined); }}
            onClose={() => setPanel(undefined)} />
        )}
        {panel === 'connection' && (
          <Sheet title="AlphaGenome Connection" onClose={() => setPanel(undefined)}>
            <form className="sheet-form" onSubmit={(event) => {
              event.preventDefault();
              setConnecting(true);
              setKey(keyInput.trim());
              settingsRequest.retry();
              cells.retry();
            }}>
              {connected && <Message>{key ? 'Connected with a key for this page.' : 'Connected with your local key.'}</Message>}
              <label>AlphaGenome API key
                <input type="password" value={keyInput} onChange={(event) => setKeyInput(event.currentTarget.value)}
                  autoComplete="off" spellCheck={false} aria-describedby="api-key-storage" />
                <small id="api-key-storage">A pasted key stays in memory until reload. For automatic connection, set <code>ALPHAGENOME_API_KEY</code> in your local <code>.env</code> file.</small>
              </label>
              {cells.loading && <Message>Loading RNA-seq cell types…</Message>}
              {cells.error && <Message error>{cells.error}</Message>}
              {cells.data?.length === 0 && <Message error>AlphaGenome returned no human RNA-seq cell types.</Message>}
              {connecting && !cells.loading && !settingsRequest.loading && !shouldConnect &&
                <Message error>Enter an API key or add one to the project’s .env file.</Message>}
              <div className="sheet-actions">
                <button className="button-primary" type="submit" disabled={cells.loading}>
                  {keyInput.trim() ? 'Connect' : 'Use Local Key'}<Icon name="arrow" />
                </button>
              </div>
            </form>
          </Sheet>
        )}
        {panel === 'appearance' && (
          <Sheet title="Appearance" onClose={() => setPanel(undefined)}>
            <fieldset className="material-options">
              <legend className="sr-only">Workspace material</legend>
              {styles.map(({ id, label }) => <label key={id}>
                <input type="radio" name="lab-material" checked={material === id}
                  onChange={() => setAppearance((prior) => ({ ...prior, [workspace]: id }))} />
                <strong>{label}</strong>
              </label>)}
            </fieldset>
            <div className="sheet-actions"><button type="button" className="button-primary" onClick={() => setPanel(undefined)}>Done</button></div>
          </Sheet>
        )}
      </div>
    </>
  );
}
