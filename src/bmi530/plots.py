"""Figures for the experiment design and results (``VisualizeResults``)."""

from __future__ import annotations

import io

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.figure import Figure  # noqa: E402
from matplotlib.ticker import FuncFormatter  # noqa: E402

from bmi530.experiment import GeneInfo, GenomicRegion  # noqa: E402
from bmi530.results import ResultsProcessor, bin_mean  # noqa: E402

REF_COLOR = "#4C78A8"
PERT_COLOR = "#E45756"
DIFF_POS = "#E45756"
DIFF_NEG = "#4C78A8"
REGION_COLOR = "#F2CF5B"
GENE_COLOR = "#333333"

_mb = FuncFormatter(lambda x, _: f"{x / 1e6:,.3f}")


def _draw_gene(ax, gene: GeneInfo, exons, view: GenomicRegion, y: float = 0.5, color=GENE_COLOR, label=True):
    lo, hi = max(gene.start, view.start), min(gene.end, view.end)
    if lo < hi:
        ax.plot([lo, hi], [y, y], color=color, lw=1)
    for s, e in exons:
        s, e = max(s, view.start), min(e, view.end)
        if s < e:
            ax.add_patch(plt.Rectangle((s, y - 0.18), e - s, 0.36, color=color, lw=0))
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
    if label:
        x = min(max(gene.tss, view.start), view.end)
        ax.text(x, y - 0.45, f"{gene.gene_name} ({gene.strand})", ha="center", va="top", fontsize=9)


def design_figure(
    gene: GeneInfo, exons, window: GenomicRegion, region: GenomicRegion, perturbation_label: str
) -> Figure:
    """Schematic of the context window, target gene and perturbed region."""
    fig, ax = plt.subplots(figsize=(10, 1.9), constrained_layout=True)
    ax.add_patch(plt.Rectangle((window.start, -0.2), window.length, 1.4, fill=False, ec="#999", ls="--"))
    ax.axvspan(region.start, region.end, color=REGION_COLOR, alpha=0.6, lw=0)
    # Make very small regions visible at whole-window scale.
    if region.length < window.length / 300:
        ax.axvline((region.start + region.end) / 2, color=REGION_COLOR, lw=3)
    _draw_gene(ax, gene, exons, window)
    ax.set_xlim(window.start, window.end)
    ax.set_ylim(-0.6, 1.3)
    ax.set_yticks([])
    ax.xaxis.set_major_formatter(_mb)
    ax.set_xlabel(f"{window.chrom} position (Mb)")
    ax.set_title(
        f"Context window {window.to_ucsc()} ({window.length:,} bp)  |  "
        f"{perturbation_label}: {region.to_ucsc()} ({region.length:,} bp)",
        fontsize=9,
        loc="left",
    )
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    return fig


def tracks_figure(proc: ResultsProcessor, view: GenomicRegion | None = None, n_bins: int = 2000) -> Figure:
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

    fig, (ax1, ax2, ax3) = plt.subplots(
        3, 1, figsize=(10, 6.2), sharex=True, gridspec_kw={"height_ratios": [3, 2, 0.9]}, constrained_layout=True
    )
    for ax in (ax1, ax2):
        ax.axvspan(rs, re_, color=REGION_COLOR, alpha=0.35, lw=0)

    x, ref = binned(proc.reference)
    _, mean = binned(proc.perturbed_mean)
    ax1.plot(x, ref, color=REF_COLOR, lw=1, label="Reference")
    ax1.plot(x, mean, color=PERT_COLOR, lw=1, alpha=0.85, label=f"Perturbed (mean of {n_reps})")
    if n_reps > 1:
        _, sd = binned(proc.perturbed_sd)
        ax1.fill_between(x, mean - sd, mean + sd, color=PERT_COLOR, alpha=0.2, lw=0, label="±1 SD")
    ax1.set_ylabel("Predicted RNA-seq")
    ax1.legend(loc="upper right", fontsize=8, frameon=False)
    ax1.set_title(f"{params.gene.gene_name} · {params.cell_type_name} · {params.perturbation.label}", loc="left")

    _, diff = binned(proc.difference)
    ax2.fill_between(x, 0, diff, where=diff >= 0, color=DIFF_POS, lw=0, step="mid")
    ax2.fill_between(x, 0, diff, where=diff < 0, color=DIFF_NEG, lw=0, step="mid")
    ax2.axhline(0, color="#666", lw=0.6)
    ax2.set_ylabel("Perturbed − reference")

    _draw_gene(ax3, params.gene, proc.exons, view)
    ax3.axvspan(rs, re_, color=REGION_COLOR, alpha=0.6, lw=0)
    ax3.set_ylim(-0.6, 1.1)
    ax3.set_yticks([])
    ax3.set_xlim(view.start, view.end)
    ax3.xaxis.set_major_formatter(_mb)
    ax3.set_xlabel(f"{view.chrom} position (Mb)")
    for ax in (ax1, ax2, ax3):
        ax.spines[["top", "right"]].set_visible(False)
    ax3.spines["left"].set_visible(False)
    return fig


def summary_figure(proc: ResultsProcessor) -> Figure:
    """Exon-summed expression, reference vs perturbed replicates, with log2FC."""
    reps = proc.replicate_summary()
    summary = proc.gene_summary()
    fig, ax = plt.subplots(figsize=(4.2, 3.6), constrained_layout=True)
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
