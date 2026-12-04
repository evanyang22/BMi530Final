import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { DnaParticleBackground } from './DnaParticleBackground';
import { Icon, Message, Sheet } from './LabControls';
import { SingleRegion } from './SingleRegion';
import { Comparison } from './Comparison';
import { comparisonInput, draftError, experimentInput, trackKey, useResource } from './labApi';
import type { CellType, Design, Draft, LabSettings, TrackPreferences, TrackSelection, Workspace } from './labApi';

type Panel = 'connection' | 'appearance';

const destinations = {
  single: { label: 'Single Region', hash: '#work-area' },
  comparison: { label: 'Comparison', hash: '#compare-regions' },
} as const;

function currentWorkspace(): Workspace {
  return location.hash === destinations.comparison.hash ? 'comparison' : 'single';
}

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

type WorkspaceSlide = { from: Workspace; top: number; exitX: number; enterX: number };

function useHeaderFade(workspace: Workspace, ready: boolean) {
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    const bar = header.current;
    const setup = document.querySelector(`${destinations[workspace].hash} .setup-bar`);
    if (!bar || !ready || !setup) return;

    const brand = bar.querySelector<HTMLButtonElement>('.brand-mark');
    const controls = Array.from(bar.querySelectorAll<HTMLElement>('.workspace-switch, .header-tools'));
    const reducedMotion = window.matchMedia(reducedMotionQuery);
    let frame = 0;

    const update = () => {
      frame = 0;
      const overlap = bar.getBoundingClientRect().bottom - setup.getBoundingClientRect().top;
      const progress = Math.min(1, Math.max(0, overlap / 120));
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
    observer.observe(setup);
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
  const [slide, setSlide] = useState<WorkspaceSlide>();
  const [panel, setPanel] = useState<Panel>();
  const [appearance, setAppearance] = useState(0);
  const [edited, setEdited] = useState<Draft>();
  const [preferences, setPreferences] = useState<TrackPreferences>({});
  const [key, setKey] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const settingsRequest = useResource<LabSettings>('/api/state');
  const settings = settingsRequest.data ?? settingsRequest.previous;
  const shouldConnect = Boolean(key || settings?.hasKey);
  const cells = useResource<CellType[]>(shouldConnect ? '/api/cell-types' : null, undefined, key);
  const liveCells = cells.data ?? [];
  const connected = !!cells.data?.length;
  const connectionLabel = connected ? 'AlphaGenome API connected' : 'AlphaGenome API disconnected';
  const draft = edited ?? settings?.defaultExperiment;
  const input = draft && experimentInput(draft);
  const cellSelected = !!draft && liveCells.some((cell) => cell.ontology_curie === draft.cell);
  const singleCell = liveCells.find((cell) => cell.ontology_curie === draft?.cell);
  const cellName = singleCell?.biosample_name ?? (draft?.cell === settings?.defaultExperiment.cell ? 'K562' : 'Choose a cell type');
  const validation = draft ? draftError(draft) : '';
  const designBody = input && !validation ? JSON.stringify(input) : undefined;
  const design = useResource<Design>(designBody ? '/api/design' : null, designBody, undefined, 200);
  const material = { '--glass': appearance / 100 } as CSSProperties;
  const appearanceLabel = appearance === 0 ? 'Frosted' : appearance === 100 ? 'Liquid Glass' : `${appearance}% toward Liquid Glass`;
  const header = useHeaderFade(workspace, Boolean(draft && settings));
  const main = useRef<HTMLElement>(null);
  const navigation = useRef(workspace);
  const scrollPositions = useRef<Record<Workspace, number>>({ single: 0, comparison: 0 });

  const navigate = useCallback((next: Workspace, { push = false, focus = false } = {}) => {
    const prior = navigation.current;
    if (next === prior) return;

    const stage = main.current;
    const previous = stage?.querySelector(destinations[prior].hash);
    const outgoing = previous?.getBoundingClientRect();
    if (stage && outgoing?.width && !window.matchMedia(reducedMotionQuery).matches) {
      const incoming = stage.querySelector(destinations[next].hash)?.getBoundingClientRect();
      const left = stage.getBoundingClientRect().left;
      const direction = next === 'comparison' ? 1 : -1;
      setSlide({
        from: prior,
        top: outgoing.top,
        exitX: outgoing.left - left,
        enterX: incoming?.width ? incoming.left - left : direction * window.innerWidth,
      });
    } else {
      setSlide(undefined);
    }

    scrollPositions.current[prior] = window.scrollY;
    navigation.current = next;
    if (push) history.pushState(null, '', destinations[next].hash);
    if (next === 'comparison') setVisitedComparison(true);
    setWorkspace(next);
    if (focus || previous?.contains(document.activeElement)) requestAnimationFrame(() => {
      if (navigation.current === next) document.getElementById(`heading-${next}`)?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    const restoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    const syncLocation = () => navigate(currentWorkspace());
    window.addEventListener('hashchange', syncLocation);
    window.addEventListener('popstate', syncLocation);
    return () => {
      history.scrollRestoration = restoration;
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener('popstate', syncLocation);
    };
  }, [navigate]);

  useLayoutEffect(() => {
    window.scrollTo(0, scrollPositions.current[workspace]);
  }, [workspace]);

  useLayoutEffect(() => {
    if (!slide) return;
    const entering = main.current?.querySelector(destinations[workspace].hash);
    const leaving = main.current?.querySelector(destinations[slide.from].hash);
    const finish = () => setSlide((current) => current === slide ? undefined : current);
    if (!entering || !leaving) {
      finish();
      return;
    }

    const direction = workspace === 'comparison' ? 1 : -1;
    const options = { duration: 320, easing: 'cubic-bezier(.22, .68, .3, 1)', fill: 'both' } as const;
    const enter = entering.animate({ transform: [`translateX(${slide.enterX}px)`, 'translateX(0)'] }, options);
    const exit = leaving.animate({ transform: [`translateX(${slide.exitX}px)`, `translateX(${-direction * window.innerWidth}px)`] }, options);
    const motion = window.matchMedia(reducedMotionQuery);
    motion.addEventListener('change', finish);
    void Promise.all([enter.finished, exit.finished]).then(finish, () => {});
    return () => {
      motion.removeEventListener('change', finish);
      enter.cancel();
      exit.cancel();
    };
  }, [slide, workspace]);

  useEffect(() => {
    if (connecting && !settingsRequest.loading && !cells.loading && connected) {
      setConnecting(false);
      setKeyInput('');
      setPanel((active) => active === 'connection' ? undefined : active);
    }
  }, [connecting, connected, settingsRequest.loading, cells.loading]);

  function activate(event: MouseEvent<HTMLAnchorElement>, next: Workspace) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(next, { push: true, focus: event.detail === 0 });
  }

  function workspaceVisibility(name: Workspace) {
    const outgoing = slide?.from === name ? slide : undefined;
    const inactive = workspace !== name;
    return {
      hidden: inactive && !outgoing,
      inert: inactive,
      'data-leaving': outgoing ? true : undefined,
      style: outgoing ? { top: outgoing.top } : undefined,
    };
  }

  function openConnection() {
    setKeyInput('');
    setConnecting(false);
    setPanel('connection');
  }

  const selectTrack: TrackSelection = (target, id, choices) => {
    const choice = choices.find(([index]) => String(index) === id);
    if (choice) setPreferences((prior) => ({ ...prior, [trackKey(target)]: choice }));
  };

  return (
    <>
      <DnaParticleBackground />
      <div className="lab-app" style={material} data-workspace={workspace} data-refracting={appearance > 0 || undefined}
        data-sliding={!!slide || undefined}>
        <svg className="glass-filter" width="0" height="0" aria-hidden="true">
          <defs>
            <filter id="lab-liquid-refraction" colorInterpolationFilters="sRGB">
              <feTurbulence type="fractalNoise" baseFrequency=".010 .018" numOctaves="1" seed="8" result="ripples" />
              <feDisplacementMap in="SourceGraphic" in2="ripples" scale={24 * (appearance / 100) ** 2}
                xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </defs>
        </svg>
        <a className="lab-skip" href={`#heading-${workspace}`} onClick={(event) => {
          event.preventDefault();
          const heading = document.getElementById(`heading-${workspace}`);
          heading?.focus({ preventScroll: true });
          heading?.parentElement?.scrollIntoView({ block: 'start' });
        }}>Skip to workspace</a>
        <header className="lab-header" ref={header}>
          <div className="lab-brand">
            <button className="brand-mark" type="button" aria-label="Perturbation Lab · Back to top"
              onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia(reducedMotionQuery).matches ? 'auto' : 'smooth' })}>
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

        <main className="lab-main" ref={main}>
          {!draft || !input || !settings ? (
            <section className="glass-surface data-card boot-card">
              <h1 id={`heading-${workspace}`} tabIndex={-1}>{destinations[workspace].label}</h1>
              {settingsRequest.error ? <Message error onRetry={settingsRequest.retry}>{settingsRequest.error}</Message>
                : <Message>Loading the experiment setup…</Message>}
            </section>
          ) : <>
            <section id="work-area" className="lab-workspace" {...workspaceVisibility('single')} aria-labelledby="heading-single">
              <h1 className="sr-only" id="heading-single" tabIndex={-1}>{destinations.single.label}</h1>
              <SingleRegion draft={draft} input={input} settings={settings} cells={liveCells} onDraft={setEdited}
                preferences={preferences} onTrack={selectTrack} connected={connected} cellSelected={cellSelected}
                keyValue={key} design={design} validation={validation} onConnect={openConnection} />
            </section>
            {visitedComparison && <section id="compare-regions" className="lab-workspace" {...workspaceVisibility('comparison')} aria-labelledby="heading-comparison">
              <h1 className="sr-only" id="heading-comparison" tabIndex={-1}>{destinations.comparison.label}</h1>
              <Comparison input={comparisonInput(input)} cellName={cellName} connected={connected} cellSelected={cellSelected}
                keyValue={key} methods={settings.perturbations} preferences={preferences} onTrack={selectTrack} />
            </section>}
          </>}
        </main>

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
          <Sheet title="Appearance" className="glass-surface appearance-sheet" onClose={() => setPanel(undefined)}>
            <div className="material-slider">
              <input type="range" min={0} max={100} value={appearance} aria-label="Glass transparency" aria-valuetext={appearanceLabel}
                onChange={(event) => setAppearance(event.currentTarget.valueAsNumber)} />
              <div className="material-endpoints" aria-hidden="true"><span>Frosted</span><span>Liquid Glass</span></div>
            </div>
            <div className="sheet-actions"><button type="button" className="button-primary" onClick={() => setPanel(undefined)}>Done</button></div>
          </Sheet>
        )}
      </div>
    </>
  );
}
