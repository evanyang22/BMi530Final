import { useEffect, useRef, useState } from 'react';
import { singleInterpretation } from '../../interpretation.js';
import { Icon, Message, Progress } from './LabControls';
import { GenomePreview, SignalPlot } from './LabPlots';
import { decimal, experimentInput, number, percent, signed, useJob, useResource } from './labApi';
import type { Design, Draft, LabSettings, TrackResult, Zoom } from './labApi';

function ExperimentDetails({ result }: { result: TrackResult }) {
  const { summary, qc } = result;
  const exonSums = [summary.reference_exon_sum, summary.perturbed_exon_sum_mean];
  const scale = Math.max(...exonSums, 1e-6);
  return (
    <section className="glass-surface data-card experiment-details" aria-labelledby="experiment-details-title">
      <h2 id="experiment-details-title">Experiment Details</h2>
      <div className="details-content">
        <section aria-labelledby="exon-summary">
          <h3 id="exon-summary">Expression across exons</h3>
          <div className="exon-summary-bars">
            {exonSums.map((value, i) => <div className="exon-summary-row" key={i}>
              <span>{i === 0 ? 'Reference' : 'Perturbed'}</span>
              <div className="exon-summary-track" aria-hidden="true">
                <i className={i === 0 ? 'exon-bar-ref' : 'exon-bar-pert'} style={{ width: `${100 * value / scale}%` }} />
              </div>
              <strong>{decimal.format(value)}</strong>
            </div>)}
          </div>
        </section>
        <div className="details-tables">
          <section>
            <h3>Per-replicate results</h3>
            <div className="table-wrap" tabIndex={0} aria-label="Per-replicate results table">
              <table>
                <thead><tr><th scope="col">Run</th><th scope="col">Reference</th><th scope="col">Perturbed</th><th scope="col">Log₂ change</th></tr></thead>
                <tbody>{result.replicates.map((item) => <tr key={item.replicate}>
                  <th scope="row">{item.replicate}</th><td>{decimal.format(item.reference_exon_sum)}</td>
                  <td>{decimal.format(item.perturbed_exon_sum)}</td><td>{signed(item.log2_fold_change)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>
          <section>
            <h3>Sequence QC</h3>
            <div className="table-wrap" tabIndex={0} aria-label="Sequence quality table">
              <table>
                <thead><tr><th scope="col">Run</th><th scope="col">Reference GC</th><th scope="col">Perturbed GC</th><th scope="col">Identical bases</th></tr></thead>
                <tbody>{qc.region_gc_perturbed.map((value, index) => <tr key={index}>
                  <th scope="row">{index + 1}</th><td>{percent.format(qc.region_gc_reference)}</td>
                  <td>{percent.format(value)}</td><td>{percent.format(qc.identity_to_reference[index])}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}

export function SingleRegion({ draft, group, setGroup, settings, cellName, connected, keyValue, design,
  validation, onAdvanced, onConnect }: {
  draft: Draft; group: 'near' | 'far' | 'custom'; setGroup: (group: 'near' | 'far') => void;
  settings: LabSettings; cellName: string; connected: boolean; keyValue: string;
  design: { data?: Design; loading: boolean; error?: string; retry: () => void };
  validation: string; onAdvanced: () => void; onConnect: () => void;
}) {
  const input = experimentInput(draft);
  const current = JSON.stringify(input);
  const job = useJob<string>();
  const [resultVisible, setResultVisible] = useState(false);
  const [track, setTrack] = useState('');
  const [zoom, setZoom] = useState<Zoom>('window');
  const chart = useRef<HTMLElement>(null);
  const run = job.completed;
  const query = new URLSearchParams({ zoom });
  if (track !== '') query.set('track', track);
  const result = useResource<TrackResult>(run ? `/api/runs/${run.id}/result?${query}` : null);
  const controlResult = result.data ?? result.previous;
  useEffect(() => { setResultVisible(false); }, [current]);
  useEffect(() => {
    if (!run) return;
    setTrack('');
    setZoom('window');
    setResultVisible(true);
  }, [run]);
  const canRun = connected && !job.busy && !job.canResume && !!design.data && !design.data.errors.length;
  const region = design.data?.region;
  const shown = resultVisible ? controlResult : undefined;
  const insight = shown ? singleInterpretation(shown.summary, shown.region.length) : undefined;

  function scrollToChart() {
    chart.current?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <>
      <section className="glass-surface setup-bar" aria-label="Single region setup">
        <div className="setup-context">
          <div className="context-type"><strong>{draft.gene}</strong><span>{cellName} · {draft.window} · {settings.perturbations[draft.perturbation]}</span></div>
          <div className="preset-control" aria-label="Classroom region">
            <button type="button" aria-pressed={group === 'near'} onClick={() => setGroup('near')}>Near TSS</button>
            <button type="button" aria-pressed={group === 'far'} onClick={() => setGroup('far')}>Far upstream</button>
          </div>
        </div>
        <div className="setup-actions">
          <button className="button-secondary glass-control advanced-trigger" type="button" onClick={onAdvanced}><Icon name="sliders" />Advanced Settings</button>
          <button className="button-secondary glass-control" type="button" disabled={!design.data}
            onClick={() => { setResultVisible(false); scrollToChart(); }}>Preview Region</button>
          <button className="button-primary glass-control" type="button" disabled={!canRun}
            onClick={() => {
              void job.start('/api/runs', input, current, keyValue);
            }}><Icon name="play" />{job.busy ? 'Running…' : 'Run Prediction'}</button>
        </div>
        <div className="setup-footer">
          {region && <span>{region.label} · {number.format(region.length)} bp</span>}
          {design.data && <span>{design.data.calls} predictions</span>}
          {!connected && <button type="button" className="text-action" onClick={onConnect}>Connect AlphaGenome to run <Icon name="arrow" /></button>}
        </div>
        {job.busy && job.status && <Progress progress={job.status.progress} message={job.status.message} />}
        {job.error && <Message error onRetry={job.canResume ? job.resume : undefined}>{job.error}</Message>}
      </section>

      <div className="workspace-grid single-grid">
        <section className="glass-surface data-card" aria-labelledby="single-chart-title" ref={chart}>
          <header className="card-heading">
            <h2 id="single-chart-title">{resultVisible ? 'RNA-seq Signal' : 'Genomic Region'}</h2>
            {run && !resultVisible && <button className="button-secondary" type="button"
              onClick={() => setResultVisible(true)}>Latest Result<Icon name="arrow" /></button>}
          </header>
          {resultVisible ? <>
            {run?.input !== current && <Message>Previous run{shown ? ` · ${shown.region.label}` : ''}</Message>}
            {controlResult && <div className="chart-controls">
              <label>RNA-seq track
                <select value={track || String(controlResult.track)} onChange={(event) => setTrack(event.currentTarget.value)}>
                  {controlResult.tracks.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <label>Zoom
                <select value={zoom} onChange={(event) => setZoom(event.currentTarget.value as Zoom)}>
                  {Object.entries(controlResult.zooms).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <button className="button-secondary" type="button"
                disabled={zoom !== 'region' && !controlResult.zooms.region}
                onClick={() => setZoom(zoom === 'region' ? 'window' : 'region')}>
                {zoom === 'region' ? 'Back to Context' : 'Focus Perturbation'}
              </button>
            </div>}
            {result.loading && (shown ? <Message>Updating RNA-seq signal…</Message>
              : <div className="chart-well empty-chart" role="status">Loading RNA-seq signal…</div>)}
            {result.error && <Message error onRetry={result.retry}>{result.error}</Message>}
            {shown && <SignalPlot result={shown} onFocusRegion={shown.zooms.region ? () => setZoom(zoom === 'region' ? 'window' : 'region') : undefined} />}
          </> : <>
            {design.data ? <GenomePreview design={design.data} /> : <div className="chart-well empty-chart">
              <p>{design.loading ? 'Preparing the genomic preview…' : 'The selected genomic interval will appear here.'}</p>
            </div>}
            {validation && <Message error>{validation}</Message>}
            {design.error && <Message error onRetry={design.retry}>{design.error}</Message>}
            {design.data?.errors.filter((error) => connected || error !== 'Select a cell type.').map((error) => <Message key={error} error>{error}</Message>)}
            {design.data?.notes.map((note) => <p className="muted" key={note}>{note}</p>)}
          </>}
        </section>

        <aside className="glass-surface insight-card" aria-labelledby="single-insight-title">
          <h2 id="single-insight-title">{insight ? 'What We Saw' : 'Experiment Setup'}</h2>
          {insight && shown ? <>
            <p>{insight.observation}</p>
            <p className="muted">{insight.takeaway}</p>
            <section className="technical-metrics" aria-labelledby="technical-metrics-title">
              <h3 id="technical-metrics-title">Technical Metrics</h3>
              <dl className="data-list">
                <div><dt>Log₂ fold change</dt><dd>{signed(shown.summary.log2_fold_change_mean)}
                  {shown.summary.n_replicates > 1 && <> ± {decimal.format(shown.summary.log2_fold_change_sd)}</>}</dd></div>
                <div><dt>Reference exon sum</dt><dd>{decimal.format(shown.summary.reference_exon_sum)}</dd></div>
                <div><dt>Perturbed exon sum</dt><dd>{decimal.format(shown.summary.perturbed_exon_sum_mean)}</dd></div>
                <div><dt>Gene in window</dt><dd>{percent.format(shown.summary.gene_fraction_in_window)}</dd></div>
              </dl>
            </section>
            {shown.summary.gene_fraction_in_window < 1 && <p className="muted">Only exons inside the selected window contribute to the gene summary.</p>}
          </> : <>
            <dl className="data-list">
              <div><dt>Reference assembly</dt><dd>hg38</dd></div>
              <div><dt>Strand</dt><dd>{design.data ? (design.data.gene.strand === '+' ? 'Forward (+)' : 'Reverse (−)') : '—'}</dd></div>
              <div><dt>Transcription start</dt><dd>{design.data ? number.format(design.data.gene.tss + 1) : '—'}</dd></div>
            </dl>
          </>}
        </aside>
      </div>
      {shown && <ExperimentDetails result={shown} />}
    </>
  );
}
