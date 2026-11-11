"""End-to-end tests of runner + results with fake sequence and model services (no network)."""

import numpy as np
import pandas as pd
import pytest

from bmi530.client import DemoClient, TrackSet, summarise_cell_types
from bmi530.experiment import ExperimentParameters, GeneInfo, GenomicRegion, PerturbationType, region_relative_to_tss
from bmi530.genome_data import GeneAnnotation, interval_mask, merge_intervals
from bmi530.plots import design_figure, figure_png, summary_figure, tracks_figure
from bmi530.results import ResultsProcessor, log2_fold_change
from bmi530.runner import ExperimentRunner

GENE = GeneInfo("ENSG1", "TESTG", "chr1", 100_000, 105_000, "+", "protein_coding")
EXONS = [(100_000, 100_500), (102_000, 102_300), (104_500, 105_000)]
WINDOW = 2**14


class FakeSequences:
    """Deterministic pseudo-genome."""

    def __init__(self):
        self.calls = []

    def fetch(self, region):
        self.calls.append(region)
        rng = np.random.default_rng(region.start)
        return "".join(rng.choice(list("ACGT"), size=region.length))


class CountingClient:
    """Signal = 1 for every non-N base; records the sequences it is sent."""

    name = "fake"

    def __init__(self):
        self.sequences = []

    def rna_seq_cell_types(self):
        return pd.DataFrame({"ontology_curie": ["X:1"], "biosample_name": ["x"], "biosample_type": ["t"], "n_tracks": [3]})

    def predict_rna_seq(self, sequence, ontology_curie):
        self.sequences.append(sequence)
        signal = np.array([c != "N" for c in sequence], dtype=np.float32)
        values = np.stack([signal, 2 * signal, 3 * signal], axis=1)
        meta = pd.DataFrame({"name": ["plus", "minus", "unstranded"], "strand": ["+", "-", "."]})
        return TrackSet(values, meta, 1)


def params(kind=PerturbationType.N_MASK, reps=1, region=None):
    return ExperimentParameters(
        gene=GENE,
        ontology_curie="X:1",
        cell_type_name="x",
        window_length=WINDOW,
        region=region or GenomicRegion("chr1", 100_000, 100_500),  # first exon
        perturbation=kind,
        n_replicates=reps,
        seed=1,
    )


def test_runner_sends_reference_and_perturbed_sequences():
    client = CountingClient()
    result = ExperimentRunner(client, FakeSequences()).run(params(PerturbationType.DINUC_SHUFFLE, reps=3))
    assert len(client.sequences) == 4
    assert all(len(s) == WINDOW for s in client.sequences)
    ref = client.sequences[0]
    s, e = result.region_offsets
    for pert in client.sequences[1:]:
        assert pert[:s] == ref[:s] and pert[e:] == ref[e:]
        assert pert[s:e] != ref[s:e]
    assert len(result.perturbed) == 3
    assert result.qc["region_gc_perturbed"] == [result.qc["region_gc_reference"]] * 3


def test_runner_rejects_invalid_params():
    with pytest.raises(ValueError):
        ExperimentRunner(CountingClient(), FakeSequences()).run(params(region=GenomicRegion("chr1", 0, 10)))


def test_n_mask_gene_summary_matches_expected_drop():
    result = ExperimentRunner(CountingClient(), FakeSequences()).run(params())
    proc = ResultsProcessor(result, EXONS)
    # Gene on + strand -> + track first, unstranded second, minus track excluded.
    assert [i for i, _ in proc.track_options()] == [0, 2]
    summary = proc.gene_summary()
    exon_bp = sum(e - s for s, e in EXONS)
    assert summary["reference_exon_sum"] == exon_bp
    assert summary["perturbed_exon_sum_mean"] == exon_bp - 500
    assert summary["log2_fold_change_mean"] == pytest.approx(np.log2((exon_bp - 500 + 1) / (exon_bp + 1)))
    assert summary["gene_fraction_in_window"] == 1.0
    diff = proc.difference
    s, e = result.region_offsets
    assert np.all(diff[s:e] == -1) and np.all(np.delete(diff, np.s_[s:e]) == 0)


def test_track_table_binning():
    result = ExperimentRunner(CountingClient(), FakeSequences()).run(params())
    proc = ResultsProcessor(result, EXONS)
    full = proc.track_table()
    assert len(full) == WINDOW and full["start_1based"].iloc[0] == result.window.start + 1
    binned = proc.track_table(128)
    assert len(binned) == WINDOW // 128
    assert binned["reference"].mean() == pytest.approx(full["reference"].mean())


def test_demo_client_end_to_end_and_plots():
    region = region_relative_to_tss(GENE, 2000, 500)
    result = ExperimentRunner(DemoClient(), FakeSequences()).run(params(PerturbationType.GC_SHUFFLE, 2, region))
    proc = ResultsProcessor(result, EXONS)
    assert proc.perturbed_matrix.shape == (2, WINDOW)
    assert np.isfinite(proc.gene_summary()["log2_fold_change_mean"])
    for fig in (
        tracks_figure(proc),
        summary_figure(proc),
        design_figure(GENE, EXONS, result.window, region, "GC shuffle"),
    ):
        assert figure_png(fig, dpi=50).startswith(b"\x89PNG")


def test_log2_fold_change():
    assert log2_fold_change(np.array([3.0]), 1.0)[0] == pytest.approx(1.0)


def test_merge_intervals_and_mask():
    assert merge_intervals([(5, 10), (0, 3), (8, 12), (12, 14)]) == [(0, 3), (5, 14)]
    mask = interval_mask([(0, 3), (8, 20)], GenomicRegion("chr1", 2, 10))
    assert mask.tolist() == [True, False, False, False, False, False, True, True]


def test_gene_annotation_from_gtf():
    gtf = pd.DataFrame(
        [
            ("chr1", 0, 1000, "+", "gene", "G1", "TP53", "protein_coding"),
            ("chr1", 0, 100, "+", "exon", "G1", "TP53", "protein_coding"),
            ("chr1", 50, 200, "+", "exon", "G1", "TP53", "protein_coding"),
            ("chr1", 500, 600, "+", "exon", "G1", "TP53", "protein_coding"),
            ("chr2", 0, 10, "-", "gene", "G2", "TP53BP1", "protein_coding"),
            ("chr3", 0, 10, "-", "gene", "G3", "XTP53X", "lncRNA"),
            ("chrUn_x", 0, 10, "+", "gene", "G4", "TP53Z", "lncRNA"),
        ],
        columns=["Chromosome", "Start", "End", "Strand", "Feature", "gene_id", "gene_name", "gene_type"],
    )
    ann = GeneAnnotation.from_gtf_dataframe(gtf)
    assert ann.search("tp53") == ["TP53", "TP53BP1", "XTP53X"]
    g = ann.gene("tp53")
    assert (g.chrom, g.start, g.end, g.strand) == ("chr1", 0, 1000, "+")
    assert ann.merged_exons("G1") == [(0, 200), (500, 600)]
    with pytest.raises(KeyError):
        ann.gene("NOPE")


def test_summarise_cell_types():
    meta = pd.DataFrame(
        {
            "ontology_curie": ["A:1", "A:1", "B:2"],
            "biosample_name": ["beta", "beta", "Alpha"],
            "biosample_type": ["t", "t", "c"],
        }
    )
    out = summarise_cell_types(meta)
    assert out["ontology_curie"].tolist() == ["B:2", "A:1"]
    assert out["n_tracks"].tolist() == [1, 2]
