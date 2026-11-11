from collections import Counter

import numpy as np
import pytest

from bmi530.experiment import PerturbationType
from bmi530.perturbations import (
    apply_perturbation,
    dinucleotide_counts,
    dinucleotide_shuffle,
    gc_fraction,
    mononucleotide_shuffle,
    n_mask,
)


def random_seq(n, seed=0, alphabet="ACGT"):
    rng = np.random.default_rng(seed)
    return "".join(rng.choice(list(alphabet), size=n))


@pytest.mark.parametrize("seed", range(20))
def test_dinucleotide_shuffle_preserves_dinucleotide_counts(seed):
    seq = random_seq(500, seed)
    out = dinucleotide_shuffle(seq, np.random.default_rng(seed))
    assert len(out) == len(seq)
    assert dinucleotide_counts(out) == dinucleotide_counts(seq)
    assert Counter(out) == Counter(seq)
    assert out[0] == seq[0] and out[-1] == seq[-1]


def test_dinucleotide_shuffle_handles_n_and_skewed_sequences():
    seq = "NNNN" + "CG" * 30 + "AAAAAAAT" + random_seq(100, 3, "ACGTN") + "N"
    out = dinucleotide_shuffle(seq, np.random.default_rng(1))
    assert dinucleotide_counts(out) == dinucleotide_counts(seq)


def test_dinucleotide_shuffle_actually_shuffles():
    seq = random_seq(1000, 7)
    out = dinucleotide_shuffle(seq, np.random.default_rng(7))
    identity = np.mean([a == b for a, b in zip(seq, out)])
    assert identity < 0.6


@pytest.mark.parametrize("seq", ["", "A", "AC", "AAAA"])
def test_dinucleotide_shuffle_trivial_inputs(seq):
    assert dinucleotide_shuffle(seq, np.random.default_rng(0)) == seq


def test_dinucleotide_shuffle_reproducible_with_seed():
    seq = random_seq(300, 2)
    a = dinucleotide_shuffle(seq, np.random.default_rng(42))
    b = dinucleotide_shuffle(seq, np.random.default_rng(42))
    c = dinucleotide_shuffle(seq, np.random.default_rng(43))
    assert a == b
    assert a != c


def test_mononucleotide_shuffle_preserves_composition_and_gc():
    seq = random_seq(400, 5)
    out = mononucleotide_shuffle(seq, np.random.default_rng(0))
    assert Counter(out) == Counter(seq)
    assert gc_fraction(out) == gc_fraction(seq)
    assert out != seq


def test_n_mask():
    assert n_mask("ACGT") == "NNNN"


def test_apply_perturbation_only_changes_region():
    seq = random_seq(200, 9)
    out = apply_perturbation(seq, 50, 120, PerturbationType.N_MASK, np.random.default_rng(0))
    assert out[:50] == seq[:50]
    assert out[120:] == seq[120:]
    assert out[50:120] == "N" * 70


@pytest.mark.parametrize("kind", list(PerturbationType))
def test_apply_perturbation_preserves_length_and_flanks(kind):
    seq = random_seq(300, 11)
    out = apply_perturbation(seq, 100, 200, kind, np.random.default_rng(0))
    assert len(out) == len(seq)
    assert out[:100] == seq[:100] and out[200:] == seq[200:]


@pytest.mark.parametrize("start,end", [(-1, 10), (10, 10), (0, 301), (20, 5)])
def test_apply_perturbation_rejects_bad_regions(start, end):
    with pytest.raises(ValueError):
        apply_perturbation(random_seq(300), start, end, PerturbationType.N_MASK, np.random.default_rng(0))


def test_gc_fraction_ignores_n():
    assert gc_fraction("GCNN") == 1.0
    assert gc_fraction("NNNN") == 0.0
    assert gc_fraction("ATGC") == 0.5
