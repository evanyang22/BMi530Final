"""Model clients: the real AlphaGenome API and an offline synthetic demo model.

Both implement the ``PredictionClient`` protocol so the rest of the app does not
care which one is in use.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np
import pandas as pd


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
        values = np.stack([signal, 0.6 * signal[::-1]], axis=1).astype(np.float32)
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
