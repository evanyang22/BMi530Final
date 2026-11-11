"""Results processing and data analysis (``ResultsProcessor`` / ``DataAnalysis``)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from bmi530.genome_data import interval_mask
from bmi530.runner import ExperimentResult

PSEUDOCOUNT = 1.0


class ResultsProcessor:
    """Turns raw model output into per-position tracks and a gene-level summary.

    ``exons`` are genomic (0-based, end-exclusive) intervals of the target gene.
    """

    def __init__(self, result: ExperimentResult, exons: list[tuple[int, int]], track_index: int | None = None):
        self.result = result
        self.exons = exons
        options = self.track_options()
        if not options:
            raise ValueError("No RNA-seq tracks were returned for this cell type.")
        self.track_index = track_index if track_index is not None else options[0][0]

    # --- track selection ----------------------------------------------------------

    def track_options(self) -> list[tuple[int, str]]:
        """(index, label) of tracks on the gene's strand or unstranded, gene strand first."""
        meta = self.result.reference.metadata
        strand = self.result.params.gene.strand
        strands = meta["strand"].astype(str) if "strand" in meta else pd.Series(["."] * len(meta))
        names = meta["name"].astype(str) if "name" in meta else pd.Series([f"track {i}" for i in range(len(meta))])
        same = [(i, f"{names[i]} ({strands[i]})") for i in range(len(meta)) if strands[i] == strand]
        unstranded = [(i, f"{names[i]} ({strands[i]})") for i in range(len(meta)) if strands[i] not in "+-"]
        return same + unstranded

    # --- per-position tracks ------------------------------------------------------

    def _expand(self, values: np.ndarray) -> np.ndarray:
        """Expand binned values to 1 bp resolution over the window."""
        res = self.result.reference.resolution
        out = np.repeat(values, res) if res > 1 else values
        return out[: self.result.window.length]

    @property
    def positions(self) -> np.ndarray:
        """0-based genomic coordinate of every base in the window."""
        return np.arange(self.result.window.start, self.result.window.end)

    @property
    def reference(self) -> np.ndarray:
        return self._expand(self.result.reference.values[:, self.track_index])

    @property
    def perturbed_matrix(self) -> np.ndarray:
        """Shape (n_replicates, window_length)."""
        return np.stack([self._expand(t.values[:, self.track_index]) for t in self.result.perturbed])

    @property
    def perturbed_mean(self) -> np.ndarray:
        return self.perturbed_matrix.mean(axis=0)

    @property
    def perturbed_sd(self) -> np.ndarray:
        m = self.perturbed_matrix
        return m.std(axis=0, ddof=1) if len(m) > 1 else np.zeros(m.shape[1])

    @property
    def difference(self) -> np.ndarray:
        """Mean perturbed minus reference, per position."""
        return self.perturbed_mean - self.reference

    @property
    def exon_mask(self) -> np.ndarray:
        return interval_mask(self.exons, self.result.window)

    def gene_fraction_in_window(self) -> float:
        gene = self.result.params.gene
        inside = self.result.window.intersect(gene.region)
        return inside.length / gene.region.length if inside else 0.0

    # --- gene-level summary -------------------------------------------------------

    def replicate_summary(self) -> pd.DataFrame:
        """One row per perturbed replicate: exon-summed expression and log2 fold change."""
        mask = self.exon_mask
        ref_sum = float(self.reference[mask].sum())
        pert_sums = self.perturbed_matrix[:, mask].sum(axis=1)
        return pd.DataFrame(
            {
                "replicate": np.arange(1, len(pert_sums) + 1),
                "reference_exon_sum": ref_sum,
                "perturbed_exon_sum": pert_sums,
                "log2_fold_change": log2_fold_change(pert_sums, ref_sum),
            }
        )

    def gene_summary(self) -> dict:
        reps = self.replicate_summary()
        lfc = reps["log2_fold_change"].to_numpy()
        p = self.result.params
        return {
            "gene": p.gene.gene_name,
            "gene_id": p.gene.gene_id,
            "cell_type": f"{p.cell_type_name} ({p.ontology_curie})",
            "perturbation": p.perturbation.label,
            "region": p.region.to_ucsc(),
            "window": self.result.window.to_ucsc(),
            "track": dict(self.track_options()).get(self.track_index, str(self.track_index)),
            "n_replicates": len(reps),
            "seed": p.seed,
            "reference_exon_sum": float(reps["reference_exon_sum"].iloc[0]),
            "perturbed_exon_sum_mean": float(reps["perturbed_exon_sum"].mean()),
            "log2_fold_change_mean": float(lfc.mean()),
            "log2_fold_change_sd": float(lfc.std(ddof=1)) if len(lfc) > 1 else 0.0,
            "gene_fraction_in_window": self.gene_fraction_in_window(),
            "model": self.result.model_name,
        }

    # --- export -----------------------------------------------------------------

    def track_table(self, bin_size: int = 1) -> pd.DataFrame:
        """Per-position (or per-bin, mean-aggregated) table for CSV export. Positions are 1-based."""
        cols = {
            "chrom": self.result.window.chrom,
            "start_1based": self.positions + 1,
            "reference": self.reference,
            "perturbed_mean": self.perturbed_mean,
            "perturbed_sd": self.perturbed_sd,
            "difference": self.difference,
            "in_exon": self.exon_mask,
        }
        df = pd.DataFrame(cols)
        if bin_size > 1:
            group = np.arange(len(df)) // bin_size
            agg = {c: "mean" for c in ("reference", "perturbed_mean", "perturbed_sd", "difference")}
            agg |= {"chrom": "first", "start_1based": "first", "in_exon": "max"}
            df = df.groupby(group).agg(agg)[list(cols)]
        return df


def log2_fold_change(perturbed, reference, pseudocount: float = PSEUDOCOUNT):
    return np.log2((np.asarray(perturbed) + pseudocount) / (reference + pseudocount))


def bin_mean(x: np.ndarray, n_bins: int) -> tuple[np.ndarray, np.ndarray]:
    """Average ``x`` into at most ``n_bins`` bins; returns (bin centre index, values)."""
    if len(x) <= n_bins:
        return np.arange(len(x)), x
    edges = np.linspace(0, len(x), n_bins + 1).astype(int)
    sums = np.add.reduceat(x, edges[:-1])
    counts = np.diff(edges)
    centres = (edges[:-1] + edges[1:]) / 2
    return centres, sums / counts
