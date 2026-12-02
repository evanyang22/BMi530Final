"""RNA-seq comparisons, summary tables, and PNG exports."""

from __future__ import annotations

import io
from typing import TYPE_CHECKING

import numpy as np
import pandas as pd

from .experiment import ExperimentResult
from .genome import GeneInfo, GenomicRegion, interval_mask

if TYPE_CHECKING:
    from matplotlib.figure import Figure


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


# Downloadable figures


REF_COLOR = "#4C78A8"
PERT_COLOR = "#E45756"
DIFF_POS = "#E45756"
DIFF_NEG = "#4C78A8"
REGION_COLOR = "#F2CF5B"
GENE_COLOR = "#333333"

TRACK_THEMES = {
    "atlas": {"ground": "#FCF8EE", "ink": "#23352D", "line": "#A89E85", "reference": "#225D53",
              "perturbed": "#A3492D", "region": "#DCA883", "gain": "#356C74", "loss": "#A3492D"},
}


def _draw_gene(ax, gene: GeneInfo, exons, view: GenomicRegion, color=GENE_COLOR):
    from matplotlib.patches import Rectangle

    y = 0.5
    lo, hi = max(gene.start, view.start), min(gene.end, view.end)
    if lo < hi:
        ax.plot([lo, hi], [y, y], color=color, lw=1)
    for s, e in exons:
        s, e = max(s, view.start), min(e, view.end)
        if s < e:
            ax.add_patch(Rectangle((s, y - 0.18), e - s, 0.36, color=color, lw=0))
    if view.start <= gene.tss < view.end:
        direction = 1 if gene.strand == "+" else -1
        arrow_len = view.length * 0.03 * direction
        ax.annotate(
            "",
            xy=(gene.tss + arrow_len, y + 0.42),
            xytext=(gene.tss, y + 0.42),
            arrowprops=dict(arrowstyle="->", color=color, lw=1.2),
        )
        ax.plot([gene.tss, gene.tss], [y, y + 0.42], color=color, lw=1.2)
    x = min(max(gene.tss, view.start), view.end)
    ax.text(x, y - 0.45, f"{gene.gene_name} ({gene.strand})", ha="center", va="top", fontsize=9,
            color=color if color != GENE_COLOR else None)


def tracks_figure(proc: ResultsProcessor, view: GenomicRegion | None = None, n_bins: int = 2000, *,
                  theme: dict[str, str] | None = None) -> Figure:
    """Reference vs perturbed overlay, difference track, and gene annotation."""
    window = proc.result.window
    view = view or window
    a, b = view.start - window.start, view.end - window.start
    x0 = proc.positions[a:b]

    def binned(y):
        idx, vals = bin_mean(y[a:b], n_bins)
        return x0[0] + idx, vals

    params = proc.result.params
    rs, re_ = params.region.start, params.region.end
    n_reps = len(proc.result.perturbed)
    ref_color = theme["reference"] if theme else REF_COLOR
    pert_color = theme["perturbed"] if theme else PERT_COLOR
    region_color = theme["region"] if theme else REGION_COLOR

    from matplotlib.figure import Figure
    from matplotlib.ticker import FuncFormatter

    fig = Figure(figsize=(8.6, 5.2) if theme else (10, 6.2), layout="constrained")
    ax1, ax2, ax3 = fig.subplots(3, 1, sharex=True, gridspec_kw={"height_ratios": [3, 2, 0.9]})
    for ax in (ax1, ax2):
        ax.axvspan(rs, re_, color=region_color, alpha=0.35, lw=0)

    x, ref = binned(proc.reference)
    _, mean = binned(proc.perturbed_mean)
    ax1.plot(x, ref, color=ref_color, lw=1, label="Reference")
    ax1.plot(x, mean, color=pert_color, lw=1, alpha=0.85, linestyle="--" if theme else "-",
             label=f"Perturbed (mean of {n_reps})")
    if n_reps > 1:
        _, sd = binned(proc.perturbed_sd)
        ax1.fill_between(x, mean - sd, mean + sd, color=pert_color, alpha=0.2, lw=0, label="±1 SD")
    ax1.set_ylabel("Predicted RNA-seq")
    ax1.legend(loc="upper right", fontsize=11 if theme else 8, frameon=False,
               labelcolor=theme["ink"] if theme else None)
    ax1.set_title(f"{params.gene.gene_name} · {params.cell_type_name} · {params.perturbation.label}", loc="left",
                  color=theme["ink"] if theme else None)

    _, diff = binned(proc.difference)
    ax2.fill_between(x, 0, diff, where=diff >= 0, color=theme["gain"] if theme else DIFF_POS, lw=0, step="mid")
    ax2.fill_between(x, 0, diff, where=diff < 0, color=theme["loss"] if theme else DIFF_NEG, lw=0, step="mid")
    ax2.axhline(0, color=theme["line"] if theme else "#666", lw=0.6)
    ax2.set_ylabel("Perturbed − reference")

    _draw_gene(ax3, params.gene, proc.exons, view, color=theme["ink"] if theme else GENE_COLOR)
    ax3.axvspan(rs, re_, color=region_color, alpha=0.6, lw=0)
    ax3.set_ylim(-0.6, 1.1)
    ax3.set_yticks([])
    ax3.set_xlim(view.start, view.end)
    if theme:
        fig.set_facecolor(theme["ground"])
        ax3.xaxis.set_major_formatter(FuncFormatter(lambda x, _: f"{x + 1:,.0f}"))
        ax3.set_xlabel(f"{view.chrom} position (bp)")
    else:
        ax3.xaxis.set_major_formatter(FuncFormatter(lambda x, _: f"{x / 1e6:,.3f}"))
        ax3.set_xlabel(f"{view.chrom} position (Mb)")
    for ax in (ax1, ax2, ax3):
        ax.spines[["top", "right"]].set_visible(False)
        if theme:
            ax.set_facecolor(theme["ground"])
            ax.tick_params(colors=theme["ink"])
            ax.xaxis.label.set_color(theme["ink"])
            ax.yaxis.label.set_color(theme["ink"])
            for side in ("left", "bottom"):
                ax.spines[side].set_color(theme["line"])
    ax3.spines["left"].set_visible(False)
    return fig


def summary_figure(proc: ResultsProcessor) -> Figure:
    """Exon-summed expression, reference vs perturbed replicates, with log2FC."""
    reps = proc.replicate_summary()
    summary = proc.gene_summary()
    from matplotlib.figure import Figure

    fig = Figure(figsize=(4.2, 3.6), layout="constrained")
    ax = fig.subplots()
    ref = summary["reference_exon_sum"]
    pert = reps["perturbed_exon_sum"].to_numpy()
    sd = pert.std(ddof=1) if len(pert) > 1 else 0
    ax.bar([0], [ref], color=REF_COLOR, width=0.6)
    ax.bar([1], [pert.mean()], yerr=[sd] if sd else None, color=PERT_COLOR, width=0.6, capsize=6)
    if len(pert) > 1:
        jitter = np.linspace(-0.15, 0.15, len(pert))
        ax.scatter(1 + jitter, pert, color="black", s=12, zorder=3)
    ax.set_xticks([0, 1], ["Reference", "Perturbed"])
    ax.set_ylabel(f"Σ predicted RNA-seq over\n{summary['gene']} exons")
    lfc, lsd = summary["log2_fold_change_mean"], summary["log2_fold_change_sd"]
    ax.set_title(f"log2FC = {lfc:+.3f}" + (f" ± {lsd:.3f}" if len(pert) > 1 else ""), fontsize=10)
    ax.spines[["top", "right"]].set_visible(False)
    return fig


def figure_png(fig: Figure, dpi: int = 200) -> bytes:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, bbox_inches="tight")
    return buf.getvalue()
