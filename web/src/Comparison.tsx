import { useEffect, useRef, useState } from 'react';
import { distanceLabel } from './interpretation.js';
import { Icon, Message, Progress } from './LabControls';
import { ComparisonLocus, RemainingSignal, SignalPlot } from './LabPlots';
import { decimal, percent, trackQuery, useJob, useResource } from './labApi';
import type {
  ComparisonDesign, ComparisonInput, ComparisonResult, LabSettings, TrackPreferences,
  TrackResult, TrackSelection, Zoom,
} from './labApi';

const effectThreshold = .05;
const meetsThreshold = (value: number) => Math.abs(value) + Number.EPSILON >= effectThreshold;

function Conclusion({ result, inspect }: { result: ComparisonResult; inspect: (index: number) => void }) {
  const { near, far } = result.medians;
  const ranked = result.regions.flatMap((region) => region.fraction === null
    ? [] : [{ region, change: region.fraction - 1 }])
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.region.index - b.region.index);
  const strongest = ranked[0];
  const candidate = strongest && meetsThreshold(strongest.change) ? strongest : undefined;
  const displayedChange = (value: number) => percent.format(Math.abs(value));
  const tied = candidate && ranked.some(({ region, change }) => region.index !== candidate.region.index
    && meetsThreshold(change) && displayedChange(change) === displayedChange(candidate.change));
  const gap = near === null || far === null ? null : far - near;
  const replicates = candidate?.region.replicateFractions;
  const sameDirection = candidate && replicates?.filter((value) => Math.sign(value - 1) === Math.sign(candidate.change)).length;

  return (
    <section className="glass-surface data-card comparison-conclusion" aria-labelledby="comparison-insight">
      <h2 id="comparison-insight">Conclusion</h2>
      {candidate ? <>
        <p><strong>Inspect interval {candidate.region.index + 1} ({distanceLabel(candidate.region)}) first.</strong>{' '}
          It had {tied ? 'one of the largest predicted changes' : 'the largest predicted change'} of the eight intervals,
          a {displayedChange(candidate.change)} {candidate.change < 0 ? 'decrease' : 'increase'} in exon signal.
          {replicates && <> {sameDirection} of {replicates.length} shuffles {candidate.change < 0 ? 'decreased' : 'increased'} the predicted signal.</>}
        </p>
        <button className="button-secondary glass-control" type="button" onClick={() => inspect(candidate.region.index)}>
          View interval {candidate.region.index + 1} signal<Icon name="arrow" />
        </button>
      </> : <p>{ranked.length ? 'None of the eight intervals had a predicted change of at least 5 percentage points.'
        : 'The reference exon signal is zero for this track, so remaining signal and the largest change are unavailable.'}</p>}
      {gap !== null && near !== null && far !== null && (
        <p className="muted">
          {meetsThreshold(gap) ? `The ${gap > 0 ? 'near' : 'farther-upstream'} group had the lower median.`
            : 'The group medians were within the 5-point threshold.'}{' '}
          Near: {percent.format(near)}. Farther upstream: {percent.format(far)}.
          {' '}Difference: {decimal.format(100 * Math.abs(gap))} percentage points.
        </p>
      )}
    </section>
  );
}

export function Comparison({ input, cellName, connected, cellSelected, keyValue, methods, preferences, onTrack }: {
  input: ComparisonInput;
  cellName: string;
  connected: boolean;
  cellSelected: boolean;
  keyValue: string;
  methods: LabSettings['perturbations'];
  preferences: TrackPreferences;
  onTrack: TrackSelection;
}) {
  const signature = JSON.stringify(input);
  const preview = useResource<ComparisonDesign>(input.gene && input.cell ? '/api/comparisons/design' : null, signature, undefined, 200);
  const comparison = useJob<ComparisonInput>();
  const run = comparison.completed;
  const runSignature = run ? JSON.stringify(run.input) : '';
  const hasPrevious = !!run && runSignature !== signature;
  const [showPrevious, setShowPrevious] = useState(false);
  const [selection, setSelection] = useState({ signature: '', index: 0 });
  const [zoom, setZoom] = useState<Zoom>('region');
  const detailSection = useRef<HTMLElement>(null);

  useEffect(() => setShowPrevious(false), [signature, run]);
  useEffect(() => setZoom('region'), [run]);

  const showingResult = !!run && (!hasPrevious || showPrevious);
  const activeSignature = showingResult ? runSignature : signature;
  const selected = selection.signature === activeSignature ? selection.index : 0;
  const select = (index: number) => setSelection({ signature: activeSignature, index });
  const query = new URLSearchParams(run ? trackQuery(run.input, preferences) : {});
  const summary = useResource<ComparisonResult>(showingResult ? `/api/comparisons/${run.id}/summary?${query}` : null);
  const visibleSummary = summary.data ?? summary.previous;
  const locus = showingResult && hasPrevious ? visibleSummary : visibleSummary ?? preview.data;
  const score = summary.data?.regions.find((region) => region.index === selected);
  const detailQuery = new URLSearchParams({ region: String(selected), track: String(summary.data?.track), zoom });
  const detail = useResource<TrackResult>(showingResult && score ? `/api/comparisons/${run.id}/result?${detailQuery}` : null);
  const canStart = connected && cellSelected && !!preview.data && !comparison.busy && !comparison.canResume;

  return (
    <>
      <section className="glass-surface setup-bar" aria-label="Comparison setup">
        <div className="setup-context">
          <div className="context-type"><strong>{input.gene || 'Choose a gene'}</strong>
            <span>{cellName} · {input.window} · {methods[input.perturbation]}</span>
          </div>
        </div>
        <div className="setup-actions">
          <button className="button-primary glass-control" type="button" disabled={!canStart}
            onClick={() => { void comparison.start('/api/comparisons', input, input, keyValue); }}>
            <Icon name="play" />{comparison.busy ? 'Running…' : 'Run Comparison'}
          </button>
        </div>
        <div className="setup-footer">
          {preview.data && <span>{preview.data.regions.length} × {preview.data.regions[0].interval.length} bp</span>}
          {preview.data && <span>{preview.data.calls} predictions</span>}
          {!connected && <span>Connect AlphaGenome to run.</span>}
          {connected && !cellSelected && <span>Choose a cell type in Single Region.</span>}
        </div>
        {preview.data && preview.data.geneFraction < 1 && (
          <Message>Only exons in the window are scored ({percent.format(preview.data.geneFraction)} gene coverage).</Message>
        )}
        {comparison.busy && comparison.status && <Progress progress={comparison.status.progress} message={comparison.status.message} />}
        {comparison.error && <Message error onRetry={comparison.canResume ? comparison.resume : undefined}>{comparison.error}</Message>}
      </section>

      <section className="glass-surface data-card locus-card" aria-labelledby="locus-title">
        <header className="card-heading">
          <div>
            <h2 id="locus-title">Comparison Intervals</h2>
            {locus && <p>Select one of the {locus.regions.length} upstream intervals. Each spans {locus.regions[0].interval.length} bp.</p>}
          </div>
          {hasPrevious && <button className="button-secondary" type="button"
            onClick={() => setShowPrevious((prior) => !prior)}>{showPrevious ? 'Current Setup' : 'Previous Result'}</button>}
        </header>
        {hasPrevious && showPrevious && (
          <Message>Previous run · {run.input.gene} · {visibleSummary?.cellType ?? run.input.cell} · {run.input.window} · {methods[run.input.perturbation]}</Message>
        )}
        {locus ? <ComparisonLocus design={locus} selected={selected} select={select} /> : (
          <div className="chart-well empty-chart" role="status">
            {summary.loading ? 'Loading the previous intervals…' : preview.loading ? 'Preparing the eight upstream intervals…'
              : 'Choose a gene and cell type in Single Region to preview the intervals.'}
          </div>
        )}
        {preview.error && <Message error onRetry={preview.retry}>{preview.error}</Message>}
      </section>

      {showingResult && <section className="glass-surface data-card remaining-card" aria-labelledby="remaining-title">
        <header className="card-heading">
          <h2 id="remaining-title">Predicted RNA Signal Remaining</h2>
          {visibleSummary && <label className="comparison-track">RNA-seq track
            <select value={visibleSummary.track} onChange={(event) => onTrack(run.input, event.currentTarget.value, visibleSummary.tracks)}>
              {visibleSummary.tracks.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
            </select>
          </label>}
        </header>
        {summary.loading && <div className="chart-well empty-chart" role="status">Loading comparison results…</div>}
        {summary.error && <Message error onRetry={summary.retry}>{summary.error}</Message>}
        {summary.data && <>
          <div className="signal-legend">
            <span><i className="legend-remaining" />{methods[summary.data.method]}{summary.data.nReplicates > 1 ? ' · mean' : ''}</span>
            {summary.data.nReplicates > 1 && <span><i className="legend-shuffle" />One dot per run</span>}
          </div>
          <RemainingSignal regions={summary.data.regions} selected={selected} select={select} />
        </>}
      </section>}

      {summary.data && score && <div className="comparison-detail-grid">
        <Conclusion result={summary.data} inspect={(index) => {
          select(index);
          detailSection.current?.scrollIntoView({ block: 'nearest' });
        }} />
        <section className="glass-surface data-card region-signal" aria-labelledby="compare-detail" ref={detailSection}>
          <header className="card-heading">
            <div><h2 id="compare-detail">Region RNA-seq Signal</h2><p>Interval {score.index + 1} · {distanceLabel(score)}</p></div>
            <label className="detail-zoom">Zoom
              <select value={zoom} onChange={(event) => setZoom(event.currentTarget.value as Zoom)}>
                {Object.entries(detail.data?.zooms ?? detail.previous?.zooms ?? {
                  region: 'Perturbed region ± flank', window: 'Context window', gene: 'Gene body',
                }).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
          </header>
          {score.replicateFractions && <p className="muted">Per-run remaining signal · {score.replicateFractions.map((value) => percent.format(value)).join(' / ')}</p>}
          {detail.data && <SignalPlot result={detail.data} onFocusRegion={detail.data.zooms.region ? () => setZoom(zoom === 'region' ? 'window' : 'region') : undefined} />}
          {detail.loading && <div className="chart-well empty-chart" role="status">Loading the selected interval signal…</div>}
          {detail.error && <Message error onRetry={detail.retry}>{detail.error}</Message>}
        </section>
      </div>}
    </>
  );
}
