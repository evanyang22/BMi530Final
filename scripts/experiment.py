"""Experiment settings, sequence perturbations, and model predictions."""

from __future__ import annotations

import enum
import os
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import numpy as np
import pandas as pd
from dotenv import load_dotenv

from .genome import GeneInfo, GenomicRegion, SequenceProvider, window_around_tss


# Context windows accepted by AlphaGenome (sequence lengths must match exactly).
CONTEXT_WINDOWS: dict[str, int] = {
    "16 KB": 2**14,
    "100 KB": 2**17,
    "500 KB": 2**19,
    "1 MB": 2**20,
}


API_KEY_ENV_VAR = "ALPHAGENOME_API_KEY"

MAX_REPLICATES = 10


def load_api_key() -> str | None:
    """Read the AlphaGenome key from the environment or project .env file."""
    load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)
    return os.environ.get(API_KEY_ENV_VAR, "").strip() or None


class PerturbationType(enum.Enum):
    DINUC_SHUFFLE = "dinucleotide_shuffle"
    GC_SHUFFLE = "gc_shuffle"
    N_MASK = "n_mask"

    @property
    def label(self) -> str:
        return {
            PerturbationType.DINUC_SHUFFLE: "Dinucleotide shuffle",
            PerturbationType.GC_SHUFFLE: "GC shuffle (mononucleotide)",
            PerturbationType.N_MASK: "N-masking",
        }[self]

    @property
    def is_stochastic(self) -> bool:
        return self is not PerturbationType.N_MASK


@dataclass(frozen=True)
class ExperimentParameters:
    gene: GeneInfo
    ontology_curie: str
    cell_type_name: str
    window_length: int
    region: GenomicRegion
    perturbation: PerturbationType
    n_replicates: int = 1
    seed: int = 0

    @property
    def window(self) -> GenomicRegion:
        return window_around_tss(self.gene, self.window_length)

    @property
    def effective_replicates(self) -> int:
        return self.n_replicates if self.perturbation.is_stochastic else 1

    def region_offsets(self) -> tuple[int, int]:
        """Region position within the window sequence (0-based, end-exclusive)."""
        return self.region.start - self.window.start, self.region.end - self.window.start

    def validate(self) -> list[str]:
        """Return a list of human-readable problems (empty if the experiment is valid)."""
        errors = []
        if self.window_length not in CONTEXT_WINDOWS.values():
            errors.append(f"Context window {self.window_length} bp is not supported by AlphaGenome.")
        if not self.ontology_curie:
            errors.append("Select a cell type.")
        if self.region.chrom != self.gene.chrom:
            errors.append(
                f"Perturbation region is on {self.region.chrom} but {self.gene.gene_name} is on {self.gene.chrom}."
            )
        elif not self.window.contains(self.region):
            errors.append(
                f"Perturbation region {self.region.to_ucsc()} must lie inside the context window "
                f"{self.window.to_ucsc()}."
            )
        if self.region.length < 2:
            errors.append("Perturbation region must be at least 2 bp.")
        if not 1 <= self.n_replicates <= MAX_REPLICATES:
            errors.append(f"Replicates must be between 1 and {MAX_REPLICATES}.")
        return errors


# Sequence perturbations


def mononucleotide_shuffle(seq: str, rng: np.random.Generator) -> str:
    """Randomly permute bases. Preserves exact base composition (and thus GC%)."""
    if len(seq) < 2:
        return seq
    arr = np.frombuffer(seq.encode("ascii"), dtype=np.uint8)
    return rng.permutation(arr).tobytes().decode("ascii")


def dinucleotide_shuffle(seq: str, rng: np.random.Generator) -> str:
    """Shuffle a sequence while preserving its exact dinucleotide counts.

    Implements the Altschul-Erickson (1985) algorithm via a random Eulerian
    walk: the first and last bases are preserved, and every 2-mer occurs the
    same number of times as in the input.
    """
    n = len(seq)
    if n <= 2:
        return seq

    # Outgoing edge list for each base: edges[a] = bases that follow `a`.
    edges: dict[str, list[str]] = {}
    for a, b in zip(seq, seq[1:]):
        edges.setdefault(a, []).append(b)

    last = seq[-1]
    # Choose a random "last exit" edge for every vertex except `last` so that the
    # chosen edges form a tree pointing to `last`. Retry until that holds.
    while True:
        last_idx = {v: int(rng.integers(len(out))) for v, out in edges.items() if v != last}
        if _forms_tree(last_idx, edges, last):
            break

    # Shuffle the remaining edges of each vertex and put its last-exit edge at the end.
    ordered: dict[str, list[str]] = {}
    for v, out in edges.items():
        if v in last_idx:
            keep = last_idx[v]
            rest = out[:keep] + out[keep + 1 :]
            order = rng.permutation(len(rest))
            ordered[v] = [rest[i] for i in order] + [out[keep]]
        else:
            order = rng.permutation(len(out))
            ordered[v] = [out[i] for i in order]

    # Walk the graph from the original first base.
    pointers = dict.fromkeys(ordered, 0)
    result = [seq[0]]
    current = seq[0]
    for _ in range(n - 1):
        nxt = ordered[current][pointers[current]]
        pointers[current] += 1
        result.append(nxt)
        current = nxt
    return "".join(result)


def _forms_tree(last_idx: dict[str, int], edges: dict[str, list[str]], root: str) -> bool:
    """True if following each vertex's chosen last edge always reaches ``root``."""
    for start in last_idx:
        seen = set()
        v = start
        while v != root:
            if v in seen:
                return False
            seen.add(v)
            v = edges[v][last_idx[v]]
    return True


def n_mask(seq: str) -> str:
    """Replace every base with N (unknown base)."""
    return "N" * len(seq)


def perturb_region(seq: str, kind: PerturbationType, rng: np.random.Generator) -> str:
    """Apply one perturbation to an entire region sequence."""
    if kind is PerturbationType.DINUC_SHUFFLE:
        return dinucleotide_shuffle(seq, rng)
    if kind is PerturbationType.GC_SHUFFLE:
        return mononucleotide_shuffle(seq, rng)
    if kind is PerturbationType.N_MASK:
        return n_mask(seq)
    raise ValueError(f"Unknown perturbation type: {kind!r}")


def apply_perturbation(
    sequence: str, start: int, end: int, kind: PerturbationType, rng: np.random.Generator
) -> str:
    """Return ``sequence`` with ``sequence[start:end]`` perturbed (0-based, end-exclusive)."""
    if not 0 <= start < end <= len(sequence):
        raise ValueError(f"Region [{start}, {end}) is outside sequence of length {len(sequence)}")
    region = perturb_region(sequence[start:end], kind, rng)
    return sequence[:start] + region + sequence[end:]


# --- sequence statistics used for QC display and tests ---------------------------


def gc_fraction(seq: str) -> float:
    """GC fraction among non-N bases (0.0 if there are none)."""
    counts = Counter(seq)
    acgt = sum(counts[b] for b in "ACGT")
    return (counts["G"] + counts["C"]) / acgt if acgt else 0.0


def dinucleotide_counts(seq: str) -> Counter:
    return Counter(seq[i : i + 2] for i in range(len(seq) - 1))


# Model clients


@dataclass
class TrackSet:
    """RNA-seq predictions for one sequence.

    values: array of shape (positions / resolution, n_tracks)
    metadata: one row per track; must include ``name`` and ``strand`` columns.
    """

    values: np.ndarray
    metadata: pd.DataFrame
    resolution: int = 1


class PredictionClient(Protocol):
    name: str

    def rna_seq_cell_types(self) -> pd.DataFrame:
        """Columns: ontology_curie, biosample_name, biosample_type, n_tracks."""
        ...

    def predict_rna_seq(self, sequence: str, ontology_curie: str) -> TrackSet: ...


class AlphaGenomeClient:
    """Thin wrapper around ``alphagenome.models.v1.dna_client``."""

    name = "AlphaGenome API"

    def __init__(self, api_key: str, timeout: float | None = 30):
        from alphagenome.models.v1 import dna_client

        self._dna_client = dna_client
        self._model = dna_client.create(api_key, timeout=timeout)

    def rna_seq_cell_types(self) -> pd.DataFrame:
        meta = self._model.output_metadata(self._dna_client.Organism.HOMO_SAPIENS).rna_seq
        return summarise_cell_types(pd.DataFrame(meta))

    def predict_rna_seq(self, sequence: str, ontology_curie: str) -> TrackSet:
        output = self._model.predict_sequence(
            sequence=sequence,
            organism=self._dna_client.Organism.HOMO_SAPIENS,
            requested_outputs=[self._dna_client.OutputType.RNA_SEQ],
            ontology_terms=[ontology_curie],
        )
        tracks = output.rna_seq
        if tracks is None or tracks.num_tracks == 0:
            raise RuntimeError(f"AlphaGenome returned no RNA-seq tracks for {ontology_curie}")
        return TrackSet(
            values=np.asarray(tracks.values, dtype=np.float32),
            metadata=pd.DataFrame(tracks.metadata).reset_index(drop=True),
            resolution=int(tracks.resolution),
        )


def summarise_cell_types(meta: pd.DataFrame) -> pd.DataFrame:
    """Collapse per-track metadata to one row per ontology term."""
    for col in ("biosample_name", "biosample_type"):
        if col not in meta:
            meta[col] = ""
    out = (
        meta.groupby("ontology_curie", dropna=True)
        .agg(
            biosample_name=("biosample_name", "first"),
            biosample_type=("biosample_type", "first"),
            n_tracks=("ontology_curie", "size"),
        )
        .reset_index()
        .sort_values("biosample_name", key=lambda s: s.astype(str).str.lower())
        .reset_index(drop=True)
    )
    return out


class DemoClient:
    """Offline stand-in for AlphaGenome that produces a *synthetic* RNA-seq signal.

    The signal is a smoothed function of local CpG and GC density, so the three
    perturbations change it in characteristic ways. It is only for exercising the
    GUI without an API key -- its numbers mean nothing biologically.
    """

    name = "Demo (synthetic, offline)"

    CELL_TYPES = pd.DataFrame(
        [
            ("EFO:0002067", "K562", "cell_line"),
            ("EFO:0001187", "HepG2", "cell_line"),
            ("EFO:0002824", "HCT116", "cell_line"),
            ("UBERON:0002048", "lung", "tissue"),
            ("UBERON:0002107", "liver", "tissue"),
            ("CL:0000236", "B cell", "primary_cell"),
        ],
        columns=["ontology_curie", "biosample_name", "biosample_type"],
    ).assign(n_tracks=2)

    def rna_seq_cell_types(self) -> pd.DataFrame:
        return self.CELL_TYPES.copy()

    def predict_rna_seq(self, sequence: str, ontology_curie: str) -> TrackSet:
        arr = np.frombuffer(sequence.encode("ascii"), dtype=np.uint8)
        is_gc = np.isin(arr, np.frombuffer(b"GC", dtype=np.uint8)).astype(np.float32)
        cpg = np.zeros_like(is_gc)
        cpg[:-1] = (arr[:-1] == ord("C")) & (arr[1:] == ord("G"))
        is_n = (arr == ord("N")).astype(np.float32)
        # Per-cell-type scale so different cell types look different.
        scale = 1.0 + (sum(map(ord, ontology_curie)) % 7) / 7
        promoter = _moving_average(cpg, 2001) * 400
        body = _moving_average(is_gc, 301) * 2
        signal = (promoter + body) * (1 - _moving_average(is_n, 501)) * scale
        values = np.stack([signal, 0.6 * signal], axis=1).astype(np.float32)
        metadata = pd.DataFrame(
            {
                "name": ["demo polyA plus RNA-seq", "demo polyA plus RNA-seq"],
                "strand": ["+", "-"],
                "ontology_curie": [ontology_curie] * 2,
            }
        )
        return TrackSet(values=values, metadata=metadata, resolution=1)


def _moving_average(x: np.ndarray, width: int) -> np.ndarray:
    """Centred moving average (same length as ``x``) computed with a cumulative sum."""
    csum = np.concatenate([[0.0], np.cumsum(x, dtype=np.float64)])
    half = width // 2
    idx = np.arange(len(x))
    lo = np.clip(idx - half, 0, len(x))
    hi = np.clip(idx + half + 1, 0, len(x))
    return ((csum[hi] - csum[lo]) / width).astype(np.float32)


# Run the experiment


ProgressFn = Callable[[float, str], None]


@dataclass
class ExperimentResult:
    params: ExperimentParameters
    window: GenomicRegion
    region_offsets: tuple[int, int]
    reference: TrackSet
    perturbed: list[TrackSet]
    qc: dict = field(default_factory=dict)
    model_name: str = ""


@dataclass(frozen=True)
class ReferencePrediction:
    sequence: str
    tracks: TrackSet


class ExperimentRunner:
    def __init__(self, client: PredictionClient, sequences: SequenceProvider):
        self.client = client
        self.sequences = sequences

    def run(self, params: ExperimentParameters, progress: ProgressFn | None = None) -> ExperimentResult:
        return self.run_regions([params], progress)[0]

    def run_regions(
        self, regions: list[ExperimentParameters], progress: ProgressFn | None = None, *,
        shared_reference: ReferencePrediction | None = None,
        remember_reference: Callable[[ReferencePrediction], None] | None = None,
    ) -> list[ExperimentResult]:
        first = regions[0]
        for params in regions:
            errors = params.validate()
            if errors:
                raise ValueError("Invalid experiment: " + " ".join(errors))
            if (params.window, params.ontology_curie) != (first.window, first.ontology_curie):
                raise ValueError("Compared regions must share a context window and cell type.")

        window = first.window
        total = 2 + sum(params.effective_replicates for params in regions)
        if shared_reference is None:
            if progress:
                progress(0, f"Preparing reference sequence for {window.to_ucsc()}...")
            sequence = self.sequences.fetch(window)
            if len(sequence) != window.length:
                raise RuntimeError(f"Fetched {len(sequence)} bp, expected {window.length}")
            if progress:
                progress(1 / total, "Predicting reference sequence...")
            shared_reference = ReferencePrediction(sequence, self.client.predict_rna_seq(sequence, first.ontology_curie))
        if remember_reference:
            remember_reference(shared_reference)
        step = 2

        def report(message: str) -> None:
            nonlocal step
            if progress:
                progress(step / total, message)
            step += 1

        results = [self.predict_region(params, shared_reference.sequence, shared_reference.tracks, report, index, len(regions))
                   for index, params in enumerate(regions, 1)]
        if progress:
            progress(1, "Done")
        return results

    def predict_region(self, params, reference_sequence, reference, report, index, region_count) -> ExperimentResult:
        n_replicates = params.effective_replicates
        window = params.window
        start, end = params.region_offsets()
        rng = np.random.default_rng(params.seed)
        perturbed_sequences = [
            apply_perturbation(reference_sequence, start, end, params.perturbation, rng)
            for _ in range(n_replicates)
        ]

        perturbed = []
        for i, seq in enumerate(perturbed_sequences):
            prefix = f"Region {index}/{region_count}: " if region_count > 1 else ""
            report(f"{prefix}Predicting perturbed sequence {i + 1}/{n_replicates}...")
            perturbed.append(self.client.predict_rna_seq(seq, params.ontology_curie))
        if region_count > 1 and any(
            track.values.shape != reference.values.shape or track.resolution != reference.resolution or
            not track.metadata.equals(reference.metadata) for track in perturbed
        ):
            raise RuntimeError("The model returned inconsistent RNA-seq tracks for the compared sequences.")

        ref_region = reference_sequence[start:end]
        perturbed_regions = [seq[start:end] for seq in perturbed_sequences]
        qc = {
            "region_length": len(ref_region),
            "region_gc_reference": gc_fraction(ref_region),
            "region_gc_perturbed": [gc_fraction(region) for region in perturbed_regions],
            "region_n_fraction_reference": ref_region.count("N") / max(len(ref_region), 1),
            "identity_to_reference": [_identity(ref_region, region) for region in perturbed_regions],
        }
        return ExperimentResult(
            params=params,
            window=window,
            region_offsets=(start, end),
            reference=reference,
            perturbed=perturbed,
            qc=qc,
            model_name=getattr(self.client, "name", type(self.client).__name__),
        )


def _identity(a: str, b: str) -> float:
    if not a:
        return 1.0
    x = np.frombuffer(a.encode(), dtype=np.uint8)
    y = np.frombuffer(b.encode(), dtype=np.uint8)
    return float((x == y).mean())
