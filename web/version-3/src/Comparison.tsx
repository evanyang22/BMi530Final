import { useEffect, useState } from 'react';
import { distanceLabel, summarizeComparison } from '../../interpretation.js';
import { Icon, Message, Progress } from './LabControls';
import { ComparisonLocus, RemainingSignal, SignalPlot } from './LabPlots';
import { percent, useJob, useResource } from './labApi';
import type { ComparisonDesign, ComparisonResult, Target, TrackResult, Zoom } from './labApi';

export function Comparison({ target, cellName, connected, keyValue, onEdit, onConnect }: {
  target: Target;
  cellName: string;
  connected: boolean;
  keyValue: string;
  onEdit: () => void;
  onConnect: () => void;
}) {
  const input = { ...target, mode: 'live' };
  const signature = JSON.stringify(input);
  const preview = useResource<ComparisonDesign>(target.gene && target.cell ? '/api/comparisons/design' : null, signature);
  const comparison = useJob<string>();
  const method = useJob<undefined>();
  const run = comparison.completed;
  const hasPrevious = !!run && run.input !== signature;
  const [showPrevious, setShowPrevious] = useState(false);
  const [selection, setSelection] = useState({ signature: '', index: 0 });
  const [track, setTrack] = useState('');
  const [zoom, setZoom] = useState<Zoom>('region');
  useEffect(() => setShowPrevious(false), [signature]);
  useEffect(() => {
    if (!run) return;
    setTrack('');
    setZoom('region');
    setShowPrevious(run.input !== signature);
    // A finished submission can be shown even if the user edited the draft during the run.
  }, [run]);

  const showingResult = !!run && (!hasPrevious || showPrevious);
  const activeSignature = showingResult ? run.input : signature;
  const selected = selection.signature === activeSignature ? selection.index : 0;
  const select = (index: number) => setSelection({ signature: activeSignature, index });
  const checked = !!run && method.completed?.id === run.id;
  const summary = useResource<ComparisonResult>(
    showingResult ? `/api/comparisons/${run.id}/summary${track === '' ? '' : `?track=${track}`}` : null,
    undefined, undefined, Number(checked),
  );
  const visibleSummary = summary.data ?? summary.previous;
  const locus = visibleSummary ?? preview.data;
  const score = summary.data?.regions.find((region) => region.index === selected);
  const detailQuery = new URLSearchParams({ region: String(selected), track: String(summary.data?.track), zoom });
  const detail = useResource<TrackResult>(showingResult && score ? `/api/comparisons/${run.id}/result?${detailQuery}` : null);
  const reading = summary.data && summarizeComparison(summary.data);
  const busy = comparison.busy || method.busy;
  const progress = method.busy ? method.status : comparison.status;
  const canStart = connected && !!preview.data && !busy && !comparison.canResume && !method.canResume;
  const methodDone = checked || summary.data?.methodCheck?.phase === 'done';
  const setupWindow = preview.data?.windowLabel ?? target.window;

  return (
    <>
      <section className="glass-surface setup-bar" aria-label="Comparison setup">
        <div className="setup-context">
          <div className="context-type"><strong>{target.gene || 'Choose a gene'}</strong><span>{cellName} · {setupWindow} · N-masking</span></div>
          <button className="text-action" type="button" onClick={onEdit}>Edit Setup<Icon name="arrow" /></button>
        </div>
        <div className="setup-actions">
          <button className="button-primary glass-control" type="button" disabled={!canStart}
            onClick={() => { void comparison.start('/api/comparisons', input, signature, keyValue); }}>
            <Icon name="play" />{comparison.busy ? 'Running…' : 'Run Comparison'}
          </button>
        </div>
        <div className="setup-footer">
          <span>8 × 500 bp</span>
          <span>9 predictions</span>
          {!connected && <button type="button" className="text-action" onClick={onConnect}>Connect AlphaGenome to run<Icon name="arrow" /></button>}
        </div>
        {preview.data && (preview.data.requestedWindow !== preview.data.windowLabel || preview.data.geneFraction < 1) && (
          <Message>
            {preview.data.requestedWindow !== preview.data.windowLabel &&
              <>Window expanded from {preview.data.requestedWindow} to {preview.data.windowLabel}. </>}
            {preview.data.geneFraction < 1 && <>Only exons in the window are scored ({percent.format(preview.data.geneFraction)} gene coverage).</>}
          </Message>
        )}
        {busy && progress && <Progress progress={progress.progress} message={progress.message} />}
        {comparison.error && <Message error onRetry={comparison.canResume ? comparison.resume : undefined}>{comparison.error}</Message>}
        {method.error && <Message error onRetry={method.canResume ? method.resume : undefined}>{method.error}</Message>}
      </section>

      <section className="glass-surface data-card locus-card" aria-labelledby="locus-title-v3">
        <header className="card-heading">
          <div>
            <h2 id="locus-title-v3">Comparison Intervals</h2>
            {locus && <p>Select one of the {locus.regions.length} upstream intervals. Each masks {locus.regions[0]?.interval.length} bp.</p>}
          </div>
          {hasPrevious && <button className="button-secondary" type="button"
            onClick={() => setShowPrevious((prior) => !prior)}>{showPrevious ? 'Current Setup' : 'Latest Result'}</button>}
        </header>
        {hasPrevious && showPrevious && <Message>Showing results for the previous comparison setup.</Message>}
        {locus ? <ComparisonLocus design={locus} selected={selected} select={select} /> : (
          <div className="chart-well empty-chart" role="status">
            {preview.loading ? 'Preparing the eight upstream intervals…' : 'Choose a gene and cell type in Single Region to preview the intervals.'}
          </div>
        )}
        {preview.error && <Message error onRetry={preview.retry}>{preview.error}</Message>}
      </section>

      {showingResult && <div className="workspace-grid results-grid">
        <section className="glass-surface data-card remaining-card" aria-labelledby="remaining-title-v3">
          <header className="card-heading">
            <h2 id="remaining-title-v3">Predicted RNA Signal Remaining</h2>
            {visibleSummary && <label className="comparison-track">RNA-seq track
              <select value={track || String(visibleSummary.track)} onChange={(event) => setTrack(event.currentTarget.value)}>
                {visibleSummary.tracks.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
              </select>
            </label>}
          </header>
          {summary.loading && <div className="chart-well empty-chart" role="status">Loading comparison results…</div>}
          {summary.error && <Message error onRetry={summary.retry}>{summary.error}</Message>}
          {summary.data && <>
            <div className="signal-legend"><span><i className="legend-mask" />N-masking</span>
              {methodDone && <span><i className="legend-shuffle" />GC shuffle · one dot per run</span>}</div>
            <RemainingSignal regions={summary.data.regions} selected={selected} select={select} />
          </>}
        </section>

        {reading && <aside className="glass-surface insight-card" aria-labelledby="comparison-insight">
          <h2 id="comparison-insight">What We Saw</h2>
          <p>{reading.observation}</p>
          <h3>What We Learned</h3>
          <p>{reading.takeaway}</p>
          {reading.location && <p className="muted">{reading.location}</p>}
          <p className="muted">Remaining signal = perturbed exon sum ÷ reference exon sum.</p>
          <div className="method-action">
            <button className="button-secondary glass-control" type="button" disabled={!connected || busy || methodDone || method.canResume}
              onClick={() => { void method.start(`/api/comparisons/${run.id}/method-check`, {}, undefined, keyValue, run.id); }}>
              {methodDone ? 'Method Check Complete' : method.busy ? 'Checking…' : 'Run Method Check'}<Icon name="arrow" />
            </button>
            {!methodDone && <p className="muted">24 additional predictions</p>}
          </div>
        </aside>}
      </div>}

      {score && <section className="glass-surface data-card" aria-labelledby="compare-detail-v3">
        <header className="card-heading">
          <div><h2 id="compare-detail-v3">Region RNA-seq Signal</h2><p>{distanceLabel(score)}</p></div>
          <label className="detail-zoom">Zoom
            <select value={zoom} onChange={(event) => setZoom(event.currentTarget.value as Zoom)}>
              {Object.entries(detail.data?.zooms ?? detail.previous?.zooms ?? {
                region: 'Perturbed region ± flank', window: 'Context window', gene: 'Gene body',
              }).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
        </header>
        {score.shuffle && <p className="muted">GC shuffle {score.shuffle.map((value) => percent.format(value)).join(' / ')}</p>}
        {detail.data && <SignalPlot result={detail.data} onFocusRegion={detail.data.zooms.region ? () => setZoom(zoom === 'region' ? 'window' : 'region') : undefined} />}
        {detail.loading && <div className="chart-well empty-chart" role="status">Loading the selected interval signal…</div>}
        {detail.error && <Message error onRetry={detail.retry}>{detail.error}</Message>}
      </section>}
    </>
  );
}
