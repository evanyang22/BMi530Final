import { useEffect, useId, useRef, useState } from 'react';
import { distanceLabel } from './interpretation.js';
import { decimal, number, percent, signed } from './labApi';
import type { ComparisonDesign, Design, Gene, Interval, ScoredRegion, TrackResult } from './labApi';

function usePlotWidth() {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = container.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { container, width };
}

function genomicScale(width: number, view: Interval, left = 42) {
  const right = width - 18;
  return { left, right, x: (position: number) => left + (position - view.start) / view.length * (right - left) };
}

function CoordinateAxis({ view, x, y, width }: { view: Interval; x: (position: number) => number; y: number; width: number }) {
  const divisions = width < 430 ? 2 : 4;
  return (
    <g className="plot-axis">
      <line x1={x(view.start)} x2={x(view.end)} y1={y} y2={y} />
      {Array.from({ length: divisions + 1 }, (_, i) => {
        const position = view.start + Math.round((view.length - 1) * i / divisions);
        const anchor = i === 0 ? 'start' : i === divisions ? 'end' : 'middle';
        return <g key={i}>
          <line x1={x(position)} x2={x(position)} y1={y} y2={y + 5} />
          <text x={x(position)} y={y + 21} textAnchor={anchor}>{number.format(position + 1)}</text>
        </g>;
      })}
    </g>
  );
}

function GeneTrack({ gene, exons, view, x, y, annotate = true }: {
  gene: Gene; exons: [number, number][]; view: Interval; x: (position: number) => number; y: number; annotate?: boolean;
}) {
  const start = Math.max(gene.start, view.start);
  const end = Math.min(gene.end, view.end);
  const tss = gene.tss >= view.start && gene.tss < view.end;
  const forward = gene.strand === '+';
  const left = x(view.start);
  const right = x(view.end);
  return (
    <g>
      {end > start && <>
        <line className="gene-wire" x1={x(start)} x2={x(end)} y1={y} y2={y} />
        {Array.from({ length: Math.max(0, Math.floor((x(end) - x(start)) / 26)) }, (_, i) => {
          const center = x(start) + 13 + i * 26;
          const wing = forward ? -4 : 4;
          return <path key={i} className="gene-wire" d={`M${center + wing} ${y - 3}l${-wing} 3 ${wing} 3`} fill="none" />;
        })}
        {exons.map(([low, high]) => {
          const a = Math.max(low, view.start), b = Math.min(high, view.end);
          return b > a && <rect className="gene-exon" key={low} x={x(a)} y={y - 5} width={Math.max(1, x(b) - x(a))} height={10} rx={1.5} />;
        })}
      </>}
      {annotate && <text className="gene-name" x={left} y={y - 15}>{gene.gene_name} {forward ? '→' : '←'}</text>}
      {annotate && tss && <g>
        <line className="tss-line" x1={x(gene.tss)} x2={x(gene.tss)} y1={y - 19} y2={y + 10} />
        <text className="tss-label" x={Math.min(right - 3, Math.max(left + 50, x(gene.tss) - 5))}
          y={y - 23} textAnchor="end">TSS</text>
      </g>}
    </g>
  );
}

function IntervalBand({ region, view, x, y, height }: {
  region: Interval; view: Interval; x: (position: number) => number; y: number; height: number;
}) {
  const start = Math.max(region.start, view.start);
  const end = Math.min(region.end, view.end);
  if (end <= start || region.chrom !== view.chrom) return null;
  return <rect className="interval-band" x={x(start)} y={y} width={Math.max(2, x(end) - x(start))} height={height} rx={2} />;
}

export function GenomePreview({ design }: { design: Design }) {
  const { container, width } = usePlotWidth();
  const { gene, exons, window: view, region } = design;
  const { x } = genomicScale(width, view, 16);
  return (
    <div className="chart-well preview-well" ref={container}>
      <div className="plot-labels"><span><i className="legend-edit" />Perturbed interval</span></div>
      <svg width={width} height={160} role="img" aria-label={`${gene.gene_name} genomic preview, ${region.label} perturbed, ${view.label} context window`}>
        <IntervalBand region={region} view={view} x={x} y={26} height={91} />
        <GeneTrack gene={gene} exons={exons} view={view} x={x} y={83} />
        <CoordinateAxis view={view} x={x} y={122} width={width} />
      </svg>
    </div>
  );
}

export function ComparisonLocus({ design, selected, select }: {
  design: Pick<ComparisonDesign, 'gene' | 'exons' | 'regions'>;
  selected: number;
  select: (index: number) => void;
}) {
  const { container, width } = usePlotWidth();
  const { gene, exons, regions } = design;
  const start = Math.min(gene.start, gene.tss, ...regions.map(({ interval }) => interval.start));
  const end = Math.max(gene.end, gene.tss + 1, ...regions.map(({ interval }) => interval.end));
  const padding = Math.ceil((end - start) * .025);
  const view = { chrom: gene.chrom, start: Math.max(0, start - padding), end: end + padding, label: '' };
  const span = { ...view, length: view.end - view.start };
  const { x, left, right } = genomicScale(width, span, 18);
  const tssX = x(gene.tss);
  const labelX = Math.max(left + 65, Math.min(right - 65, tssX));
  const ordered = [...regions].sort((a, b) => a.interval.start - b.interval.start);
  const centers = ordered.map(({ interval }) => x((interval.start + interval.end) / 2));
  const gap = Math.min(25, (right - left) / (ordered.length + 1));
  // Separate the labels of adjacent intervals while keeping the bands at their genomic coordinates.
  const labelPositions = centers.map((center, i) => {
    const lower = left + 10 + i * gap;
    const upper = right - 10 - (centers.length - 1 - i) * gap;
    return Math.max(lower, Math.min(upper, center));
  });
  for (let i = 1; i < labelPositions.length; i++) {
    labelPositions[i] = Math.max(labelPositions[i], labelPositions[i - 1] + gap);
  }
  const active = regions.find((region) => region.index === selected);
  const [hovered, setHovered] = useState<number | null>(null);
  const tooltip = (region: (typeof regions)[number]) =>
    `Interval ${region.index + 1} · ${distanceLabel(region)} · ${region.coordinates}`;
  return (
    <div className="chart-well locus-well">
      <div className="locus-labels">
        <div><strong>{gene.gene_name} {gene.strand === '+' ? '→' : '←'}</strong><span>{gene.chrom} · position (bp)</span></div>
        <div className="locus-legend">
          <span><i className="locus-key-exon" />Exons</span>
          <span><i className="locus-key-interval" />Tested intervals</span>
        </div>
      </div>
      <div ref={container}>
        <svg width={width} height={167} role="img"
          aria-label={`${gene.gene_name} on ${gene.chrom}, ${gene.strand === '+' ? 'forward' : 'reverse'} strand. Transcription starts at ${number.format(gene.tss + 1)}. Eight upstream intervals share the gene’s coordinate scale.`}>
          <line className="locus-backbone" x1={left} x2={right} y1={71} y2={71} />
          <GeneTrack gene={gene} exons={exons} view={span} x={x} y={71} annotate={false} />
          <path className="locus-tss-line" d={`M${labelX} 39L${tssX} 49V71`} />
          <circle className="locus-tss-point" cx={tssX} cy={60} r={2.5} />
          <text className="locus-tss-text" x={labelX} y={17}>Transcription start</text>
          <text className="locus-tss-coordinate" x={labelX} y={34}>{number.format(gene.tss + 1)}</text>
          {ordered.map((region, i) => {
            const { index, interval } = region;
            const center = centers[i];
            const label = labelPositions[i];
            const bandWidth = x(interval.end) - x(interval.start);
            const status = selected === index ? ' locus-active' : hovered === index ? ' locus-hover' : '';
            return <g key={index} className={`locus-hit${status}`} data-region={index}
              onPointerEnter={() => setHovered(index)} onPointerLeave={() => setHovered(null)}
              onClick={() => select(index)}>
              <title>{tooltip(region)}</title>
              <path className="locus-guide" d={`M${center} 78V84L${label} 97V100`} />
              <rect className="locus-hit-area" x={x(interval.start)} y={57} width={bandWidth} height={26} />
              <rect className="locus-region" x={x(interval.start)} y={64} width={bandWidth} height={14} rx={1.5} />
              <circle className="locus-index" cx={label} cy={109} r={9} />
              <text className="locus-index-label" x={label} y={109}>{index + 1}</text>
            </g>;
          })}
          <CoordinateAxis view={span} x={x} y={135} width={width} />
        </svg>
      </div>
      <div className="locus-controls">
        {(['near', 'far'] as const).map((group) => {
          const caption = group === 'near' ? 'Nearest the transcription start' : 'Farther upstream';
          return <div className="region-group" role="group" aria-label={caption} key={group}>
            <span aria-hidden="true">{caption}</span>
            <div>{regions.filter((region) => region.group === group).map((region) => (
              <button key={region.index} type="button" aria-pressed={region.index === selected} data-region={region.index}
                title={tooltip(region)} aria-label={tooltip(region)}
                onPointerEnter={() => setHovered(region.index)} onPointerLeave={() => setHovered(null)}
                onClick={() => select(region.index)}>
                <strong>{region.index + 1}</strong><span>{number.format(region.offset)} bp</span>
              </button>
            ))}</div>
          </div>;
        })}
      </div>
      {active && <div className="locus-selected" role="status">
        <strong>Interval {active.index + 1}</strong>
        <span>{distanceLabel(active)}</span>
        <span>{active.coordinates}</span>
      </div>}
    </div>
  );
}

function linePath(positions: number[], values: number[], x: (p: number) => number, y: (v: number) => number) {
  return positions.map((position, i) => `${i === 0 ? 'M' : 'L'}${x(position).toFixed(1)},${y(values[i]).toFixed(1)}`).join(' ');
}

export function SignalPlot({ result, onFocusRegion }: { result: TrackResult; onFocusRegion?: () => void }) {
  const { container, width } = usePlotWidth();
  const clip = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => setCursor(null), [result]);
  const { gene, exons, view, region, x: positions, reference, perturbed, sd } = result;
  const { x, left, right } = genomicScale(width, view);
  const hasVariation = result.summary.n_replicates > 1;
  const difference = perturbed.map((value, i) => value - reference[i]);
  const upper = perturbed.map((value, i) => value + sd[i]);
  const lower = perturbed.map((value, i) => Math.max(0, value - sd[i]));
  const top = 33, signalBottom = 113, changeTop = 148, changeBottom = 221, annotationY = 264, axisY = 289;
  const peak = Math.max(1e-6, ...reference, ...upper);
  const change = Math.max(1e-6, ...difference.map(Math.abs));
  const signalY = (value: number) => signalBottom - value / peak * (signalBottom - top);
  const diffY = (value: number) => (changeTop + changeBottom) / 2 - value / change * (changeBottom - changeTop) / 2;
  const sdArea = hasVariation
    ? linePath(positions, upper, x, signalY) + ' ' + linePath([...positions].reverse(), [...lower].reverse(), x, signalY).replace(/^M/, 'L') + 'Z'
    : '';
  const sample = cursor !== null && cursor < positions.length ? cursor : null;

  function closest(pixel: number) {
    const position = view.start + (pixel - left) / (right - left) * view.length;
    let low = 0, high = positions.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (positions[middle] < position) low = middle + 1;
      else high = middle;
    }
    return low && Math.abs(positions[low - 1] - position) < Math.abs(positions[low] - position) ? low - 1 : low;
  }

  return (
    <>
      <div className="signal-legend">
        <span><i className="legend-reference" />Reference</span>
        <span><i className="legend-perturbed" />Perturbed{hasVariation ? ' mean' : ''}</span>
        {hasVariation && <span><i className="legend-band" />±1 SD</span>}
        <span><i className="legend-change" />Change</span>
        <span><i className="legend-edit" />Perturbed interval</span>
      </div>
      <div ref={container} className="chart-well signal-well">
        <svg width={width} height={326} tabIndex={0} role="img"
          aria-label={`RNA-seq signal for ${view.label}. Reference, perturbed, and change on one genomic axis. Use arrow keys to inspect values.`}
          onFocus={() => setCursor((prior) => prior ?? Math.floor(positions.length / 2))}
          onBlur={() => setCursor(null)}
          onPointerMove={(event) => {
            const pixel = event.clientX - event.currentTarget.getBoundingClientRect().left;
            setCursor(pixel < left || pixel > right || !positions.length ? null : closest(pixel));
          }}
          onPointerDown={(event) => {
            const pixel = event.clientX - event.currentTarget.getBoundingClientRect().left;
            if (positions.length && pixel >= left && pixel <= right) setCursor(closest(pixel));
          }}
          onPointerLeave={(event) => { if (document.activeElement !== event.currentTarget) setCursor(null); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              const step = event.key === 'ArrowLeft' ? -1 : 1;
              setCursor((prior) => Math.max(0, Math.min(positions.length - 1, (prior ?? 0) + step)));
            }
          }}>
          <defs><clipPath id={clip}><rect x={left} width={right - left} height={axisY} /></clipPath></defs>
          <g clipPath={`url(#${clip})`}>
            <IntervalBand region={region} view={view} x={x} y={12} height={axisY - 12} />
            {onFocusRegion && region.start < view.end && region.end > view.start &&
              <rect className="plot-click-area" x={x(Math.max(region.start, view.start))} y={top}
                width={Math.max(4, x(Math.min(region.end, view.end)) - x(Math.max(region.start, view.start)))}
                height={axisY - top} onClick={onFocusRegion}><title>Zoom to perturbed region</title></rect>}
          </g>
          <g className="plot-grid">
            {[top, (top + signalBottom) / 2, signalBottom, changeTop, diffY(0), changeBottom].map((y) => (
              <line key={y} x1={left} x2={right} y1={y} y2={y} />
            ))}
          </g>
          <g className="plot-axis">
            <text x={left - 6} y={top + 3} textAnchor="end">{decimal.format(peak)}</text>
            <text x={left - 6} y={signalBottom + 4} textAnchor="end">0</text>
            <text x={left - 6} y={changeTop + 4} textAnchor="end">{decimal.format(change)}</text>
            <text x={left - 6} y={diffY(0) + 4} textAnchor="end">0</text>
            <text x={left - 6} y={changeBottom + 4} textAnchor="end">{decimal.format(-change)}</text>
          </g>
          <g clipPath={`url(#${clip})`} className="signal-shapes">
            {hasVariation && <path className="sd-band" d={sdArea} />}
            <path className="curve-ref" d={linePath(positions, reference, x, signalY)} />
            <path className="curve-pert" d={linePath(positions, perturbed, x, signalY)} />
            <path className="curve-diff" d={linePath(positions, difference, x, diffY)} />
          </g>
          <text className="plot-lane-title" x={left + 5} y={top - 10}>Predicted RNA-seq signal</text>
          <text className="plot-lane-title" x={left + 5} y={changeTop - 8}>Perturbed − Reference</text>
          <GeneTrack gene={gene} exons={exons} view={view} x={x} y={annotationY} />
          <CoordinateAxis view={view} x={x} y={axisY} width={width} />
          {sample !== null && <line className="cursor-line" x1={x(positions[sample])} x2={x(positions[sample])} y1={top} y2={axisY} />}
        </svg>
        {sample !== null && <div className="plot-inspection" role="status">
          <strong>{view.chrom}:{number.format(Math.round(positions[sample]) + 1)}</strong>
          <span>Reference {decimal.format(reference[sample])}</span>
          <span>Perturbed {decimal.format(perturbed[sample])}</span>
          <span>Change {signed(difference[sample], 2)}</span>
        </div>}
      </div>
    </>
  );
}

export function RemainingSignal({ regions, selected, select }: {
  regions: ScoredRegion[]; selected: number; select: (index: number) => void;
}) {
  const max = Math.max(1.15, ...regions.flatMap((region) => [region.fraction ?? 0, ...(region.replicateFractions ?? [])])) * 1.03;
  return (
    <div className="remaining-chart">
      <div className="remaining-axis" aria-hidden="true">
        <span>Upstream of TSS</span><div><span>0%</span><span style={{ left: `${100 / max}%` }}>100%</span></div>
        <span>Remaining</span>
      </div>
      {(['near', 'far'] as const).map((group) => <section className="remaining-group" key={group}>
        <h3>{group === 'near' ? 'Near the transcription start' : 'Farther upstream'}</h3>
        {regions.filter((region) => region.group === group).map((region) => {
          const caption = region.fraction === null ? 'N/A' : percent.format(region.fraction);
          const replicates = region.replicateFractions;
          const values = replicates?.map((value) => percent.format(value)).join(', ');
          return <button className="remaining-row" key={region.index} type="button" aria-pressed={selected === region.index}
            aria-label={`Interval ${region.index + 1}, ${distanceLabel(region)}, ${region.coordinates}, ${caption} remaining${values ? ` on average. Runs: ${values}` : ''}`}
            title={`${region.coordinates} · ${caption} remaining${values ? ` on average · Runs: ${values}` : ''}`}
            onClick={() => select(region.index)}>
            <span>{number.format(region.offset)} bp</span>
            <span className={replicates ? 'remaining-track remaining-replicates' : 'remaining-track'} aria-hidden="true">
              <i className="reference-baseline" style={{ left: `${100 / max}%` }} />
              {region.fraction !== null && <i className="remaining-bar" style={{ width: `${100 * region.fraction / max}%` }} />}
              {replicates?.map((value, i) => <i key={i} className="shuffle-dot"
                style={{ left: `${100 * value / max}%`, top: `${100 * (i + 1) / (replicates.length + 1)}%` }} />)}
            </span>
            <strong>{caption}</strong>
          </button>;
        })}
      </section>)}
    </div>
  );
}
