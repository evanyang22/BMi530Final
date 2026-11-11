import pytest

from bmi530.experiment import (
    ExperimentParameters,
    GeneInfo,
    GenomicRegion,
    PerturbationType,
    region_relative_to_tss,
    window_around_tss,
)

PLUS = GeneInfo("ENSG1", "PLUSG", "chr1", 100_000, 120_000, "+", "protein_coding")
MINUS = GeneInfo("ENSG2", "MINUSG", "chr1", 100_000, 120_000, "-", "protein_coding")


def test_region_parse_and_format_round_trip():
    r = GenomicRegion.parse("chr7:55,019,017-55,020,000")
    assert r == GenomicRegion("chr7", 55_019_016, 55_020_000)
    assert r.length == 984
    assert GenomicRegion.parse(r.to_ucsc()) == r


@pytest.mark.parametrize("text", ["chr7:100", "7:1-10", "chr7:0-10", "chr7:20-10", ""])
def test_region_parse_rejects_bad_input(text):
    with pytest.raises(ValueError):
        GenomicRegion.parse(text)


def test_tss_is_strand_aware():
    assert PLUS.tss == 100_000
    assert MINUS.tss == 119_999


def test_window_centred_on_tss():
    w = window_around_tss(PLUS, 2**14)
    assert w.length == 2**14
    assert w.start == PLUS.tss - 2**13
    w = window_around_tss(MINUS, 2**14)
    assert w.start <= MINUS.tss < w.end


def test_promoter_region_strand_aware():
    plus = region_relative_to_tss(PLUS, upstream=2000, downstream=500)
    assert (plus.start, plus.end) == (98_000, 100_501)
    minus = region_relative_to_tss(MINUS, upstream=2000, downstream=500)
    # Upstream of a minus-strand gene is at higher coordinates.
    assert (minus.start, minus.end) == (119_499, 122_000)
    assert plus.length == minus.length == 2501


def make_params(**kw):
    defaults = dict(
        gene=PLUS,
        ontology_curie="EFO:0002067",
        cell_type_name="K562",
        window_length=2**14,
        region=region_relative_to_tss(PLUS, 1000, 100),
        perturbation=PerturbationType.DINUC_SHUFFLE,
        n_replicates=3,
        seed=0,
    )
    return ExperimentParameters(**(defaults | kw))


def test_valid_params_have_no_errors():
    assert make_params().validate() == []


def test_region_offsets():
    p = make_params()
    s, e = p.region_offsets()
    assert e - s == p.region.length
    assert p.window.start + s == p.region.start


@pytest.mark.parametrize(
    "kw",
    [
        dict(window_length=12345),
        dict(ontology_curie=""),
        dict(region=GenomicRegion("chr2", 100_000, 100_100)),
        dict(region=GenomicRegion("chr1", 10, 100)),  # outside window
        dict(region=GenomicRegion("chr1", 100_000, 100_001)),  # 1 bp
        dict(n_replicates=0),
    ],
)
def test_invalid_params_are_reported(kw):
    assert make_params(**kw).validate()


def test_n_mask_runs_once():
    assert make_params(perturbation=PerturbationType.N_MASK, n_replicates=5).effective_replicates == 1
    assert make_params(n_replicates=5).effective_replicates == 5
