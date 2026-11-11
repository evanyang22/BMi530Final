"""Streamlit GUI for in-silico perturbation experiments on AlphaGenome.

Run with:  uv run streamlit run src/bmi530/app.py   (or the ``bmi530`` command)
"""

from __future__ import annotations

import json

import matplotlib.pyplot as plt
import pandas as pd
import streamlit as st

from bmi530 import config
from bmi530.client import AlphaGenomeClient, DemoClient, PredictionClient
from bmi530.experiment import (
    ExperimentParameters,
    GenomicRegion,
    PerturbationType,
    RegionPreset,
    region_relative_to_tss,
    window_around_tss,
)
from bmi530.genome_data import GeneAnnotation, UCSCSequenceProvider
from bmi530.plots import design_figure, figure_png, summary_figure, tracks_figure
from bmi530.results import ResultsProcessor
from bmi530.runner import ExperimentRunner

API_MODE = "AlphaGenome API"
DEMO_MODE = "Demo (synthetic, offline)"


# --- cached resources ------------------------------------------------------------


@st.cache_resource(show_spinner="Loading GENCODE gene annotation (the first run downloads ~330 MB)...")
def get_annotation() -> GeneAnnotation:
    return GeneAnnotation.load_gencode()


@st.cache_resource(show_spinner=False)
def get_sequence_provider() -> UCSCSequenceProvider:
    return UCSCSequenceProvider()


@st.cache_resource(show_spinner="Connecting to AlphaGenome...")
def get_client(mode: str, api_key: str | None) -> PredictionClient:
    if mode == DEMO_MODE:
        return DemoClient()
    return AlphaGenomeClient(api_key)


@st.cache_data(show_spinner="Loading cell types with RNA-seq tracks...")
def get_cell_types(mode: str, api_key: str | None) -> pd.DataFrame:
    return get_client(mode, api_key).rna_seq_cell_types()


def show_fig(fig):
    st.pyplot(fig, clear_figure=False)
    plt.close(fig)


# --- sidebar: model selection ----------------------------------------------------


def sidebar() -> tuple[str, str | None]:
    st.sidebar.title("🧬 Perturbation Lab")
    env_key = config.load_api_key()
    mode = st.sidebar.radio(
        "Model",
        [API_MODE, DEMO_MODE],
        index=0 if env_key else 1,
        help="Demo mode uses a synthetic stand-in model so you can try the interface without an API key.",
    )
    api_key = None
    if mode == API_MODE:
        if env_key:
            st.sidebar.success(f"API key loaded from `{config.API_KEY_ENV_VAR}`.")
            api_key = env_key
        else:
            api_key = st.sidebar.text_input("AlphaGenome API key", type="password") or None
            st.sidebar.caption(
                f"Tip: put `{config.API_KEY_ENV_VAR}=...` in a `.env` file in the project folder "
                "so you don't have to paste it each time."
            )
    else:
        st.sidebar.warning("Demo mode: predictions are **synthetic** and not biologically meaningful.")
    st.sidebar.divider()
    st.sidebar.caption(
        "Genome: hg38 (sequence from the UCSC Genome Browser API). "
        "Genes: GENCODE v46. Coordinates are shown 1-based, inclusive."
    )
    return mode, api_key


# --- step 1: gene / cell type / window ---------------------------------------------


def choose_target(annotation: GeneAnnotation, cell_types: pd.DataFrame):
    st.subheader("1 · Target")
    c1, c2, c3 = st.columns([1.2, 1.6, 0.8])
    with c1:
        query = st.text_input("Search gene symbol", value="TP53")
        matches = annotation.search(query)
        if not matches:
            st.warning("No matching genes.")
            return None
        symbol = st.selectbox("Gene", matches)
        gene = annotation.gene(symbol)
    with c2:
        labels = [
            f"{r.biosample_name} — {r.ontology_curie} ({r.biosample_type}, {r.n_tracks} tracks)"
            for r in cell_types.itertuples()
        ]
        idx = st.selectbox(
            "Cell type / tissue (RNA-seq)",
            range(len(cell_types)),
            format_func=lambda i: labels[i],
            help="Only biosamples with RNA-seq output tracks are listed. Type to filter.",
        )
        cell = cell_types.iloc[idx]
    with c3:
        window_label = st.selectbox(
            "Context window",
            list(config.CONTEXT_WINDOWS),
            index=list(config.CONTEXT_WINDOWS).index(config.DEFAULT_WINDOW_LABEL),
            help="Sequence length sent to AlphaGenome, centred on the gene's TSS.",
        )
        window_length = config.CONTEXT_WINDOWS[window_label]
    st.caption(
        f"**{gene.gene_name}** · {gene.gene_id} · {gene.gene_type} · {gene.region.to_ucsc()} "
        f"({gene.strand} strand, {gene.region.length:,} bp) · TSS at {gene.chrom}:{gene.tss + 1:,}"
    )
    return gene, cell, window_length


# --- step 2: perturbation design ---------------------------------------------------


def choose_perturbation(gene, window: GenomicRegion):
    st.subheader("2 · Perturbation")
    c1, c2 = st.columns([1, 1.4])
    with c1:
        kinds = list(PerturbationType)
        kind = st.radio(
            "Perturbation type",
            kinds,
            format_func=lambda k: k.label,
            captions=[k.description for k in kinds],
        )
    with c2:
        preset = st.radio("Region preset", list(RegionPreset), format_func=lambda p: p.value, horizontal=True)
        note = None
        if preset is RegionPreset.GENE_BODY:
            preset_region = gene.region
            clipped = window.intersect(preset_region)
            if clipped and clipped != preset_region:
                note = "Gene extends past the context window; the region was clipped to the window."
                preset_region = clipped
        else:
            a, b = st.columns(2)
            disabled = preset is RegionPreset.CUSTOM
            up = a.number_input("bp upstream of TSS", value=2000, step=100, disabled=disabled)
            down = b.number_input("bp downstream of TSS", value=500, step=100, disabled=disabled)
            try:
                preset_region = region_relative_to_tss(gene, int(up), int(down))
            except ValueError as exc:
                st.error(str(exc))
                return None
        # Keying the text box on the preset string resets it whenever the preset changes,
        # while still letting the user edit the coordinates by hand.
        preset_text = preset_region.to_ucsc()
        text = st.text_input(
            "Perturbation region (editable, 1-based inclusive)",
            value=preset_text,
            key=f"region::{preset.name}::{preset_text}",
        )
        if note:
            st.info(note)
        try:
            region = GenomicRegion.parse(text)
        except ValueError as exc:
            st.error(str(exc))
            return None

        r1, r2 = st.columns(2)
        reps = r1.slider(
            "Shuffle replicates",
            1,
            config.MAX_REPLICATES,
            5,
            disabled=not kind.is_stochastic,
            help="Each replicate is an independent random shuffle (one API call each).",
        )
        seed = r2.number_input("Random seed", value=0, step=1, disabled=not kind.is_stochastic)
    return kind, region, int(reps), int(seed)


# --- step 3: results ------------------------------------------------------------------


def show_results(result, exons):
    st.divider()
    st.subheader("4 · Results")
    p = result.params
    st.caption(
        f"Model: **{result.model_name}** · {p.gene.gene_name} · {p.cell_type_name} ({p.ontology_curie}) · "
        f"{p.perturbation.label} of {p.region.to_ucsc()} · window {result.window.to_ucsc()} · "
        f"{len(result.perturbed)} replicate(s), seed {p.seed}"
    )

    base = ResultsProcessor(result, exons)
    options = base.track_options()
    c1, c2 = st.columns([2, 1])
    track_idx = c1.selectbox(
        "RNA-seq track", [i for i, _ in options], format_func=dict(options).get,
        help=f"Tracks on the gene's strand ({p.gene.strand}) or unstranded.",
    )
    proc = ResultsProcessor(result, exons, track_idx)

    views = {"Whole context window": result.window}
    gene_view = result.window.intersect(p.gene.region)
    if gene_view:
        views["Gene body"] = gene_view
    pad = max(2000, p.region.length // 2)
    region_view = result.window.intersect(GenomicRegion(p.region.chrom, p.region.start - pad, p.region.end + pad))
    if region_view:
        views["Perturbed region ± flank"] = region_view
    view_name = c2.selectbox("Zoom", list(views))

    summary = proc.gene_summary()
    m1, m2, m3, m4 = st.columns(4)
    sd_txt = f" ± {summary['log2_fold_change_sd']:.3f}" if summary["n_replicates"] > 1 else ""
    m1.metric("Gene log2 fold change", f"{summary['log2_fold_change_mean']:+.3f}{sd_txt}")
    m2.metric("Reference (Σ exons)", f"{summary['reference_exon_sum']:,.1f}")
    m3.metric("Perturbed mean (Σ exons)", f"{summary['perturbed_exon_sum_mean']:,.1f}")
    m4.metric("Gene inside window", f"{summary['gene_fraction_in_window']:.0%}")
    if summary["gene_fraction_in_window"] < 1:
        st.warning(
            "Part of the gene lies outside the context window, so the gene-level summary only counts "
            "exons inside the window. Choose a larger window for a complete measurement."
        )

    tracks_fig = tracks_figure(proc, views[view_name])
    tracks_png = figure_png(tracks_fig)
    show_fig(tracks_fig)

    c1, c2 = st.columns([1, 1.3])
    with c1:
        sum_fig = summary_figure(proc)
        sum_png = figure_png(sum_fig)
        show_fig(sum_fig)
    with c2:
        reps = proc.replicate_summary()
        st.markdown("**Per-replicate gene summary**")
        st.dataframe(reps, hide_index=True, width="stretch")
        qc = result.qc
        st.markdown("**Sequence QC (perturbed region)**")
        st.dataframe(
            pd.DataFrame(
                {
                    "replicate": range(1, len(qc["region_gc_perturbed"]) + 1),
                    "GC% reference": [100 * qc["region_gc_reference"]] * len(qc["region_gc_perturbed"]),
                    "GC% perturbed": [100 * g for g in qc["region_gc_perturbed"]],
                    "% identical to reference": [100 * x for x in qc["identity_to_reference"]],
                }
            ).round(2),
            hide_index=True,
            width="stretch",
        )

    st.markdown("**Export**")
    e1, e2, e3, e4, e5 = st.columns([1, 1, 1, 1, 1])
    bin_size = e1.selectbox("CSV bin size (bp)", [1, 32, 128, 1024], index=2 if result.window.length > 2**17 else 0)
    stem = f"{p.gene.gene_name}_{p.perturbation.value}_{p.ontology_curie.replace(':', '')}"
    e2.download_button(
        "Tracks CSV", proc.track_table(bin_size).to_csv(index=False), f"{stem}_tracks_{bin_size}bp.csv", "text/csv"
    )
    summary_csv = reps.assign(**{k: v for k, v in summary.items() if k not in reps}).to_csv(index=False)
    e3.download_button("Summary CSV", summary_csv, f"{stem}_summary.csv", "text/csv")
    e4.download_button("Tracks PNG", tracks_png, f"{stem}_tracks.png", "image/png")
    e5.download_button("Summary PNG", sum_png, f"{stem}_summary.png", "image/png")
    st.download_button(
        "Experiment parameters (JSON)",
        json.dumps(summary | {"qc": result.qc}, indent=2, default=float),
        f"{stem}_experiment.json",
        "application/json",
    )


# --- page -------------------------------------------------------------------------


def main():
    st.set_page_config(page_title="AlphaGenome Perturbation Lab", page_icon="🧬", layout="wide")
    mode, api_key = sidebar()
    st.title("AlphaGenome in-silico perturbation")
    st.write(
        "Perturb a region near a gene and see how AlphaGenome's predicted RNA-seq changes. "
        "Pick a gene, cell type and context window, choose a perturbation, then run."
    )

    if mode == API_MODE and not api_key:
        st.info("Enter an AlphaGenome API key in the sidebar, or switch to Demo mode.")
        st.stop()

    try:
        annotation = get_annotation()
        cell_types = get_cell_types(mode, api_key)
    except Exception as exc:  # network / auth problems are shown to the user
        st.error(f"Could not initialise: {exc}")
        st.stop()

    target = choose_target(annotation, cell_types)
    if target is None:
        st.stop()
    gene, cell, window_length = target
    window = window_around_tss(gene, window_length)
    exons = annotation.merged_exons(gene.gene_id)

    design = choose_perturbation(gene, window)
    if design is None:
        st.stop()
    kind, region, reps, seed = design

    params = ExperimentParameters(
        gene=gene,
        ontology_curie=cell.ontology_curie,
        cell_type_name=str(cell.biosample_name),
        window_length=window_length,
        region=region,
        perturbation=kind,
        n_replicates=reps,
        seed=seed,
    )

    st.subheader("3 · Review & run")
    show_fig(design_figure(gene, exons, window, region, kind.label))
    errors = params.validate()
    for err in errors:
        st.error(err)
    n_calls = params.effective_replicates + 1
    st.caption(f"This experiment makes **{n_calls}** model calls (1 reference + {n_calls - 1} perturbed).")

    if st.button("▶ Run experiment", type="primary", disabled=bool(errors)):
        bar = st.progress(0.0, text="Starting...")
        runner = ExperimentRunner(get_client(mode, api_key), get_sequence_provider())
        try:
            result = runner.run(params, progress=lambda f, msg: bar.progress(min(f, 1.0), text=msg))
        except Exception as exc:
            bar.empty()
            st.error(f"Experiment failed: {exc}")
        else:
            bar.empty()
            st.session_state["result"] = result
            st.session_state["exons"] = exons

    if "result" in st.session_state:
        show_results(st.session_state["result"], st.session_state["exons"])


if __name__ == "__main__":
    main()
