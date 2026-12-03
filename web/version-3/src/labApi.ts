import { useEffect, useRef, useState } from 'react';

export type Workspace = 'single' | 'comparison';
export type Zoom = 'window' | 'gene' | 'region';
export type Method = 'n_mask' | 'gc_shuffle' | 'dinucleotide_shuffle';

export interface Target {
  gene: string;
  cell: string;
  window: string;
}

export interface Draft extends Target {
  perturbation: Method;
  preset: 'tss' | 'gene' | 'custom';
  upstream: number | '';
  downstream: number | '';
  coordinates: string;
  replicates: number | '';
  seed: number | '';
}

export interface LabSettings {
  hasKey: boolean;
  windows: Record<string, number>;
  perturbations: Record<Method, string>;
  maxReplicates: number;
  example: Draft;
  classroom: { offsets: Record<'near' | 'far', number>; width: number };
}

export interface CellType {
  ontology_curie: string;
  biosample_name: string;
  n_tracks: number;
}

export interface Interval {
  chrom: string;
  start: number;
  end: number;
  length: number;
  label: string;
}

export interface Gene {
  gene_name: string;
  chrom: string;
  start: number;
  end: number;
  strand: '+' | '-';
  tss: number;
}

type Exons = [number, number][];
export type TrackChoices = [number, string][];

export interface Design {
  gene: Gene;
  window: Interval;
  region: Interval;
  exons: Exons;
  calls: number;
  errors: string[];
  notes: string[];
}

export interface ExperimentSummary {
  gene: string;
  cell_type: string;
  model: string;
  perturbation: string;
  region: string;
  seed: number;
  n_replicates: number;
  log2_fold_change_mean: number;
  log2_fold_change_sd: number;
  reference_exon_sum: number;
  perturbed_exon_sum_mean: number;
  gene_fraction_in_window: number;
}

export interface TrackResult {
  gene: Gene;
  exons: Exons;
  view: Interval;
  region: Interval;
  x: number[];
  reference: number[];
  perturbed: number[];
  sd: number[];
  track: number;
  tracks: TrackChoices;
  zoom: Zoom;
  zooms: Partial<Record<Zoom, string>>;
  summary: ExperimentSummary;
  replicates: {
    replicate: number;
    reference_exon_sum: number;
    perturbed_exon_sum: number;
    log2_fold_change: number;
  }[];
  qc: {
    region_gc_reference: number;
    region_gc_perturbed: number[];
    identity_to_reference: number[];
    sequence_source?: string;
  };
}

export interface TestedRegion {
  index: number;
  group: 'near' | 'far';
  offset: number;
  coordinates: string;
  interval: Interval;
}

export interface ScoredRegion extends TestedRegion {
  fraction: number | null;
  shuffle: number[] | null;
}

export interface ComparisonDesign {
  gene: Gene;
  exons: Exons;
  requestedWindow: string;
  windowLabel: string;
  geneFraction: number;
  regions: TestedRegion[];
}

interface JobStatus {
  phase: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  message: string;
}

export interface ComparisonResult extends Omit<ComparisonDesign, 'regions' | 'requestedWindow'> {
  regions: ScoredRegion[];
  tracks: TrackChoices;
  track: number;
  cellType: string;
  width: number;
  medians: Record<'near' | 'far', number | null>;
  shuffleMedians: Record<'near' | 'far', number | null> | null;
  methodCheck: JobStatus | null;
}

class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(
  url: string, { body, key, signal }: { body?: string; key?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers = new Headers();
  if (key) headers.set('Authorization', `Bearer ${key}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', body, headers, signal });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || 'The server could not complete the request.', response.status);
  return data;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not complete. Try again.';
}

interface ResponseState<T> {
  data?: T;
  error?: string;
  loading: boolean;
}

export function useResource<T>(url: string | null, body?: string, key?: string, revision = 0) {
  const [attempt, setAttempt] = useState(0);
  const signature = url ? JSON.stringify([url, body, key, revision, attempt]) : null;
  const [result, setResult] = useState<ResponseState<T> & { signature: string; url?: string }>({ signature: '', loading: false });

  useEffect(() => {
    if (!url || !signature) return;
    const abort = new AbortController();
    request<T>(url, { body, key, signal: abort.signal }).then(
      (data) => { if (!abort.signal.aborted) setResult({ signature, url, data, loading: false }); },
      (error) => { if (!abort.signal.aborted) setResult({ signature, error: errorText(error), loading: false }); },
    );
    return () => abort.abort();
  }, [url, body, key, signature]);

  const response: ResponseState<T> = signature && signature === result.signature ? result : { loading: Boolean(url) };
  const previous = url && result.url?.split('?')[0] === url.split('?')[0] ? result.data : undefined;
  return { ...response, previous, retry: () => setAttempt((value) => value + 1) };
}

interface SubmittedJob<T> {
  id: string;
  statusUrl: string;
  input: T;
}

export function useJob<T>() {
  const [status, setStatus] = useState<JobStatus>();
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState<SubmittedJob<T>>();
  const [canResume, setCanResume] = useState(false);
  const pending = useRef<SubmittedJob<T> | undefined>(undefined);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);

  async function execute(submit?: (signal: AbortSignal) => Promise<SubmittedJob<T>>) {
    if (active.current) return;
    if (!submit && !pending.current) return;
    const abort = new AbortController();
    active.current = abort;
    setError('');
    setCanResume(false);
    setStatus({ phase: 'queued', progress: 0, message: submit ? 'Starting…' : 'Checking progress…' });

    try {
      if (submit) pending.current = await submit(abort.signal);
      const job = pending.current!;
      while (!abort.signal.aborted) {
        const report = await request<JobStatus>(job.statusUrl, { signal: abort.signal });
        if (abort.signal.aborted) return;
        setStatus(report);
        if (report.phase === 'done') {
          setCompleted(job);
          pending.current = undefined;
          return;
        }
        if (report.phase === 'error') {
          pending.current = undefined;
          setError(report.message);
          return;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 375));
      }
    } catch (failure) {
      if (!abort.signal.aborted) {
        if (failure instanceof ApiError && failure.status === 404) pending.current = undefined;
        setStatus(undefined);
        setError(errorText(failure));
        setCanResume(Boolean(pending.current));
      }
    } finally {
      active.current = undefined;
    }
  }

  function start(url: string, payload: object, input: T, key: string, existingId?: string) {
    if (pending.current || active.current) return;
    return execute(async (signal) => {
      const reply = await request<{ id: string }>(url, { key, body: JSON.stringify(payload), signal });
      const id = existingId ?? reply.id;
      return { id, input, statusUrl: existingId ? url : `${url}/${id}` };
    });
  }

  return {
    start, resume: () => execute(), status, error, completed, canResume,
    busy: status?.phase === 'queued' || status?.phase === 'running',
  };
}

export const number = new Intl.NumberFormat('en-US');
export const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
export const signed = (value: number, places = 3) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(places)}`;
export const targetOf = ({ gene, cell, window }: Target): Target => ({ gene, cell, window });

export function classroomDraft(settings: LabSettings, group: 'near' | 'far'): Draft {
  const defaults = settings.example;
  const offset = settings.classroom.offsets[group];
  return {
    gene: defaults.gene, cell: defaults.cell, window: '100 KB', perturbation: 'n_mask',
    preset: 'tss', upstream: offset + settings.classroom.width - 1, downstream: -offset,
    coordinates: '', replicates: defaults.replicates, seed: defaults.seed,
  };
}

export function experimentInput(draft: Draft) {
  return {
    ...draft, mode: 'live' as const, gene: draft.gene.trim(),
    upstream: draft.preset === 'tss' ? draft.upstream : 2000,
    downstream: draft.preset === 'tss' ? draft.downstream : 500,
    coordinates: draft.preset === 'custom' ? draft.coordinates.trim() : '',
    replicates: draft.perturbation === 'n_mask' ? 1 : draft.replicates,
    seed: draft.perturbation === 'n_mask' ? 0 : draft.seed,
  };
}

export function draftError(draft: Draft, settings: LabSettings) {
  if (!draft.gene.trim()) return 'Enter a gene symbol.';
  if (draft.preset === 'custom' && !draft.coordinates.trim()) return 'Enter the chromosome, first base, and last base.';
  if (draft.preset === 'tss' && (!Number.isInteger(draft.upstream) || !Number.isInteger(draft.downstream))) {
    return 'Enter whole numbers for the TSS offsets.';
  }
  if (draft.perturbation !== 'n_mask') {
    if (typeof draft.replicates !== 'number' || !Number.isInteger(draft.replicates) ||
      draft.replicates < 1 || draft.replicates > settings.maxReplicates) {
      return `Enter between 1 and ${settings.maxReplicates} shuffle replicates.`;
    }
    if (typeof draft.seed !== 'number' || !Number.isSafeInteger(draft.seed) || draft.seed < 0) {
      return 'Enter a whole-number seed of zero or higher.';
    }
  }
  return '';
}
