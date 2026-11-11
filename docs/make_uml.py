"""Render docs/UMLDiagram_v2.png: the updated design diagram (run: uv run python docs/make_uml.py)."""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

OUT = Path(__file__).with_name("UMLDiagram_v2.png")

# (key, x, y, title, module, members)
NODES = [
    ("user", 0.535, 0.94, "User", "", []),
    ("gui", 0.535, 0.75, "Graphic User Interface", "app.py (Streamlit)",
     ["choose_target(): gene, cell type,", "    context window", "choose_perturbation(): type,",
      "    region, replicates, seed", "show_results(): plots, export"]),
    ("exp", 0.15, 0.50, "ExperimentParameters", "experiment.py",
     ["PerturbationType (dinuc / GC / N-mask)", "GenomicRegion · GeneInfo", "window_around_tss() · validate()"]),
    ("data", 0.92, 0.50, "Reference data", "genome_data.py",
     ["GeneAnnotation (GENCODE v46)", "UCSCSequenceProvider (hg38)"]),
    ("runner", 0.535, 0.50, "ExperimentRunner", "runner.py",
     ["prepare(): fetch + perturb sequences", "run(): call model, collect TrackSets"]),
    ("pert", 0.15, 0.27, "Perturbations", "perturbations.py",
     ["dinucleotide_shuffle()", "mononucleotide_shuffle()", "n_mask()"]),
    ("ag", 0.535, 0.27, "AlphaGenome", "client.py",
     ["AlphaGenomeClient (API)", "DemoClient (synthetic, offline)"]),
    ("proc", 0.92, 0.27, "ResultsProcessor", "results.py",
     ["difference, exon mask", "gene_summary(): log2FC ± SD", "track_table(): CSV export"]),
    ("viz", 0.92, 0.06, "VisualizeResults", "plots.py",
     ["design_figure()", "tracks_figure()", "summary_figure()"]),
]

EDGES = [
    ("user", "gui", "DefineExperimentType\nDefineParameters", (0.0, 0.0)),
    ("gui", "exp", "builds", (0.0, 0.0)),
    ("gui", "runner", "PrepareExperimentAndParameters", (0.0, 0.0)),
    ("runner", "data", "fetch\nsequence", (0.0, 0.0)),
    ("runner", "pert", "perturb region", (0.0, 0.0)),
    ("runner", "ag", "SendInputs /\nGetAlphaGenomeResults", (0.0, 0.0)),
    ("ag", "proc", "Experiment\nResult", (0.0, 0.0)),
    ("proc", "viz", "DataAnalysis", (0.0, 0.0)),
    ("viz", "gui", "VisualizeResults", (0.0, 0.0)),
]

W, H = 0.29, 0.16


def main():
    fig, ax = plt.subplots(figsize=(14.5, 11))
    ax.set_xlim(0, 1.17)
    ax.set_ylim(-0.03, 1.0)
    ax.axis("off")
    pos = {}
    for key, x, y, title, module, members in NODES:
        h = 0.05 if not members else H
        pos[key] = (x, y, h)
        ax.add_patch(FancyBboxPatch((x - W / 2, y - h / 2), W, h, boxstyle="round,pad=0.006",
                                    fc="#F4F6FA" if members else "white", ec="#232842", lw=1.6))
        if not members:
            ax.text(x, y, title, ha="center", va="center", fontsize=13, fontweight="bold")
            continue
        ax.text(x, y + h / 2 - 0.018, title, ha="center", va="center", fontsize=11.5, fontweight="bold")
        ax.text(x, y + h / 2 - 0.038, module, ha="center", va="center", fontsize=8.5, style="italic", color="#555")
        ax.plot([x - W / 2, x + W / 2], [y + h / 2 - 0.05] * 2, color="#232842", lw=0.8)
        for i, m in enumerate(members):
            ax.text(x - W / 2 + 0.01, y + h / 2 - 0.066 - i * 0.021, m, ha="left", va="center",
                    fontsize=8, family="monospace")

    for a, b, label, (dx, dy) in EDGES:
        xa, ya, ha = pos[a]
        xb, yb, hb = pos[b]
        if abs(ya - yb) > 0.1:  # vertical-ish: connect top/bottom edges
            start = (xa, ya - ha / 2 if ya > yb else ya + ha / 2)
            end = (xb, yb + hb / 2 if ya > yb else yb - hb / 2)
        else:  # horizontal: connect side edges
            start = (xa + (W / 2 if xb > xa else -W / 2), ya)
            end = (xb + (-W / 2 if xb > xa else W / 2), yb)
        if (a, b) == ("viz", "gui"):  # route around the right-hand side
            lane = 1.12
            ax.plot([xa + W / 2, lane, lane], [ya, ya, yb], color="black", lw=1.6)
            start, end = (lane, yb), (xb + W / 2, yb)
        ax.add_patch(FancyArrowPatch(start, end, arrowstyle="-|>", mutation_scale=16, lw=1.6,
                                     color="black", shrinkA=0, shrinkB=0))
        mx, my = (start[0] + end[0]) / 2 + dx, (start[1] + end[1]) / 2 + dy
        if (a, b) == ("viz", "gui"):
            mx, my = 1.12, 0.40
        ax.text(mx, my, label, ha="center", va="center", fontsize=8.5, family="monospace",
                bbox=dict(fc="#D0D0D0", ec="none", pad=2))

    ax.set_title("AlphaGenome Perturbation Lab: design (v2)", fontsize=15, fontweight="bold", loc="left")
    fig.savefig(OUT, dpi=160, bbox_inches="tight", facecolor="white")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
