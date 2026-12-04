import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { singleInterpretation } from './interpretation.js';
import { ExperimentFields, Icon, Message, RunButton } from './LabControls';
import { GenomePreview, SignalPlot } from './LabPlots';
import { decimal, number, percent, signed, trackQuery, useJob, useResource } from './labApi';
import type { CellType, Design, Draft, ExperimentInput, LabSettings, TrackPreferences, TrackResult, TrackSelection, Zoom } from './labApi';

function ExperimentDetails({ result }: { result: TrackResult }) {
  const { summary, qc } = result;
  const exonSums = [summary.reference_exon_sum, summary.perturbed_exon_sum_mean];
  const scale = Math.max(...exonSums);
  const masked = summary.perturbation === 'N-masking';
  return (
    <section className="glass-surface data-card experiment-details" aria-labelledby="experiment-details-title">
      <h2 id="experiment-details-title">Experiment Results</h2>
      <div className="details-overview">
        <div className="details-takeaway">
          <p>{singleInterpretation(summary, result.region.length).takeaway}</p>
          {summary.n_replicates > 1 && <dl className="experiment-metrics">
            <div><dt>Mean log₂ fold change ± SD</dt>
              <dd>{signed(summary.log2_fold_change_mean)} ± {decimal.format(summary.log2_fold_change_sd)}</dd>
            </div>
          </dl>}
        </div>
        <section aria-labelledby="exon-summary" aria-describedby="exon-summary-units">
          <h3 id="exon-summary">Expression across exons</h3>
          <div className="exon-summary-bars">
            {exonSums.map((value, i) => <div className="exon-summary-row" key={i}>
              <span>{i === 0 ? 'Reference' : 'Perturbed'}</span>
              <div className="exon-summary-track" aria-hidden="true"
                style={{ '--exon-fill': `${scale ? 100 * value / scale : 0}%` } as CSSProperties}>
                <i className={i === 0 ? 'exon-bar-ref' : 'exon-bar-pert'} />
              </div>
              <strong>{decimal.format(value)}</strong>
            </div>)}
          </div>
          <p className="muted coverage-note" id="exon-summary-units">Normalized RNA-seq signal summed over exon bases.</p>
          {summary.gene_fraction_in_window < 1 && <p className="muted coverage-note">Only exons inside the context window are scored.</p>}
        </section>
      </div>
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
          <h3>Sequence Quality Control</h3>
          <div className="table-wrap" tabIndex={0} aria-label="Sequence quality table">
            <table>
              <thead><tr><th scope="col">Run</th><th scope="col">Reference GC</th><th scope="col">Perturbed GC</th><th scope="col">Identical bases</th></tr></thead>
              <tbody>{qc.region_gc_perturbed.map((value, index) => <tr key={index}>
                <th scope="row">{index + 1}</th><td>{percent.format(qc.region_gc_reference)}</td>
                <td>{masked ? 'N/A · Masked' : percent.format(value)}</td><td>{percent.format(qc.identity_to_reference[index])}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      </div>
    </section>
  );
}

export function SingleRegion({ draft, input, settings, cells, onDraft, connected, cellSelected, keyValue, design,
  preferences, onTrack, validation, onConnect }: {
  draft: Draft;
  input: ExperimentInput;
  settings: LabSettings;
  cells: CellType[];
  onDraft: (draft: Draft) => void;
  connected: boolean;
  cellSelected: boolean;
  keyValue: string;
  preferences: TrackPreferences;
  onTrack: TrackSelection;
  design: { data?: Design; previous?: Design; loading: boolean; error?: string; retry: () => void };
  validation: string;
  onConnect: () => void;
}) {
  const current = JSON.stringify(input);
  const job = useJob<ExperimentInput>();
  const [zoom, setZoom] = useState<Zoom>('window');
  const run = job.completed;
  const previous = run && JSON.stringify(run.input) !== current;
  const query = new URLSearchParams({ zoom, ...(run && trackQuery(run.input, preferences)) });
  const result = useResource<TrackResult>(run ? `/api/runs/${run.id}/result?${query}` : null);
  const controlResult = result.data ?? result.previous;
  const preview = design.data ?? design.previous;
  const geneLabel = preview?.gene.gene_name.toUpperCase() === input.gene ? preview.gene.label : undefined;
  useEffect(() => setZoom('window'), [run]);
  const canRun = connected && cellSelected && !job.busy && !job.canResume && !!design.data && !design.data.errors.length;

  return (
    <>
      <section className="glass-surface setup-bar single-setup" aria-labelledby="single-setup-title">
        <header className="card-heading">
          <h2 id="single-setup-title">Experiment Setup</h2>
          <RunButton label="Run prediction" progress={job.busy ? job.status?.progress : undefined} disabled={!canRun}
            onClick={() => { void job.start('/api/runs', input, input, keyValue); }} />
        </header>
        <ExperimentFields draft={draft} cells={cells} settings={settings} onChange={onDraft}
          regionLabel={preview?.region.label} geneLabel={geneLabel} />
        <div className="setup-footer">
          {design.data && <><span>Edited interval · {design.data.region.label} · {number.format(design.data.region.length)}&nbsp;bp</span>
            <span>{design.data.calls} predictions</span></>}
          {!connected && <button type="button" className="text-action" onClick={onConnect}>Connect AlphaGenome to run<Icon name="arrow" /></button>}
        </div>
        {validation && <Message error>{validation}</Message>}
        {design.error && <Message error onRetry={design.retry}>{design.error}</Message>}
        {design.data?.errors.filter((error) => connected || error !== 'Select a cell type.').map((error) => <Message key={error} error>{error}</Message>)}
        {design.data?.notes.map((note) => <p className="muted" key={note}>{note}</p>)}
        {job.error && <Message error onRetry={job.canResume ? job.resume : undefined}>{job.error}</Message>}
      </section>

      <section className="glass-surface data-card" aria-labelledby="single-chart-title">
        <header className="card-heading">
          <h2 id="single-chart-title">{run ? 'RNA-seq Signal' : 'Genomic Region'}</h2>
        </header>
        {run ? <>
          {previous && <Message>Previous run · {run.input.gene} · {controlResult?.summary.cell_type ?? run.input.cell} · {run.input.window} · {settings.perturbations[run.input.perturbation]}{controlResult && ` · ${controlResult.region.label}`}</Message>}
          {controlResult && <div className="chart-controls">
            <label>RNA-seq track
              <select value={controlResult.track} onChange={(event) => onTrack(run.input, event.currentTarget.value, controlResult.tracks)}>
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
          {result.loading && (controlResult ? <Message>Updating RNA-seq signal…</Message>
            : <div className="chart-well empty-chart" role="status">Loading RNA-seq signal…</div>)}
          {result.error && <Message error onRetry={result.retry}>{result.error}</Message>}
          {controlResult && <SignalPlot result={controlResult} onFocusRegion={controlResult.zooms.region ? () => setZoom(zoom === 'region' ? 'window' : 'region') : undefined} />}
        </> : <>
          {design.data ? <GenomePreview design={design.data} /> : <div className="chart-well empty-chart">
            <p>{design.loading ? 'Preparing the genomic preview…' : 'The selected genomic interval will appear here.'}</p>
          </div>}
        </>}
      </section>
      {controlResult && <ExperimentDetails result={controlResult} />}
    </>
  );
}
