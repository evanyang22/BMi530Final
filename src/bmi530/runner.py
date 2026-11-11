"""Experiment execution: prepare inputs, send them to the model, collect results.

Corresponds to ``PrepareExperimentAndParameters``, ``SendInputs`` and
``GetAlphaGenomeResults`` in the design.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np

from bmi530.client import PredictionClient, TrackSet
from bmi530.experiment import ExperimentParameters, GenomicRegion
from bmi530.genome_data import SequenceProvider
from bmi530.perturbations import apply_perturbation, gc_fraction

ProgressFn = Callable[[float, str], None]


@dataclass
class PreparedExperiment:
    """Sequences ready to send to the model."""

    params: ExperimentParameters
    window: GenomicRegion
    reference_sequence: str
    perturbed_sequences: list[str]
    region_offsets: tuple[int, int]


@dataclass
class ExperimentResult:
    params: ExperimentParameters
    window: GenomicRegion
    region_offsets: tuple[int, int]
    reference: TrackSet
    perturbed: list[TrackSet]
    qc: dict = field(default_factory=dict)
    model_name: str = ""


class ExperimentRunner:
    def __init__(self, client: PredictionClient, sequences: SequenceProvider):
        self.client = client
        self.sequences = sequences

    def prepare(self, params: ExperimentParameters) -> PreparedExperiment:
        errors = params.validate()
        if errors:
            raise ValueError("Invalid experiment: " + " ".join(errors))
        window = params.window
        reference = self.sequences.fetch(window)
        if len(reference) != params.window_length:
            raise RuntimeError(f"Fetched {len(reference)} bp, expected {params.window_length}")
        start, end = params.region_offsets()
        rng = np.random.default_rng(params.seed)
        perturbed = [
            apply_perturbation(reference, start, end, params.perturbation, rng)
            for _ in range(params.effective_replicates)
        ]
        return PreparedExperiment(params, window, reference, perturbed, (start, end))

    def run(self, params: ExperimentParameters, progress: ProgressFn | None = None) -> ExperimentResult:
        def report(i: int, total: int, msg: str):
            if progress:
                progress(i / total, msg)

        total = params.effective_replicates + 2
        report(0, total, f"Fetching {params.window.to_ucsc()} from hg38...")
        prepared = self.prepare(params)

        report(1, total, "Predicting reference sequence...")
        reference = self.client.predict_rna_seq(prepared.reference_sequence, params.ontology_curie)

        perturbed = []
        for i, seq in enumerate(prepared.perturbed_sequences):
            report(2 + i, total, f"Predicting perturbed sequence {i + 1}/{len(prepared.perturbed_sequences)}...")
            perturbed.append(self.client.predict_rna_seq(seq, params.ontology_curie))
        report(total, total, "Done")

        s, e = prepared.region_offsets
        ref_region = prepared.reference_sequence[s:e]
        qc = {
            "region_length": e - s,
            "region_gc_reference": gc_fraction(ref_region),
            "region_gc_perturbed": [gc_fraction(p[s:e]) for p in prepared.perturbed_sequences],
            "region_n_fraction_reference": ref_region.count("N") / max(len(ref_region), 1),
            "identity_to_reference": [
                _identity(ref_region, p[s:e]) for p in prepared.perturbed_sequences
            ],
        }
        return ExperimentResult(
            params=params,
            window=prepared.window,
            region_offsets=prepared.region_offsets,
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
