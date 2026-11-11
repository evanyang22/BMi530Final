"""Sequence perturbations: dinucleotide shuffle, GC (mononucleotide) shuffle, N-masking.

All functions are pure and take an explicit ``numpy.random.Generator`` so results
are reproducible from a seed.
"""

from __future__ import annotations

from collections import Counter

import numpy as np

from bmi530.experiment import PerturbationType


def mononucleotide_shuffle(seq: str, rng: np.random.Generator) -> str:
    """Randomly permute bases. Preserves exact base composition (and thus GC%)."""
    if len(seq) < 2:
        return seq
    arr = np.frombuffer(seq.encode("ascii"), dtype=np.uint8)
    return rng.permutation(arr).tobytes().decode("ascii")


def dinucleotide_shuffle(seq: str, rng: np.random.Generator) -> str:
    """Shuffle a sequence while preserving its exact dinucleotide counts.

    Implements the Altschul-Erickson (1985) algorithm via a random Eulerian
    walk: the first and last bases are preserved, and every 2-mer occurs the
    same number of times as in the input.
    """
    n = len(seq)
    if n <= 2:
        return seq

    # Outgoing edge list for each base: edges[a] = bases that follow `a`.
    edges: dict[str, list[str]] = {}
    for a, b in zip(seq, seq[1:]):
        edges.setdefault(a, []).append(b)

    last = seq[-1]
    # Choose a random "last exit" edge for every vertex except `last` so that the
    # chosen edges form a tree pointing to `last`. Retry until that holds.
    while True:
        last_idx = {v: int(rng.integers(len(out))) for v, out in edges.items() if v != last}
        if _forms_tree(last_idx, edges, last):
            break

    # Shuffle the remaining edges of each vertex and put its last-exit edge at the end.
    ordered: dict[str, list[str]] = {}
    for v, out in edges.items():
        if v in last_idx:
            keep = last_idx[v]
            rest = out[:keep] + out[keep + 1 :]
            order = rng.permutation(len(rest))
            ordered[v] = [rest[i] for i in order] + [out[keep]]
        else:
            order = rng.permutation(len(out))
            ordered[v] = [out[i] for i in order]

    # Walk the graph from the original first base.
    pointers = dict.fromkeys(ordered, 0)
    result = [seq[0]]
    current = seq[0]
    for _ in range(n - 1):
        nxt = ordered[current][pointers[current]]
        pointers[current] += 1
        result.append(nxt)
        current = nxt
    return "".join(result)


def _forms_tree(last_idx: dict[str, int], edges: dict[str, list[str]], root: str) -> bool:
    """True if following each vertex's chosen last edge always reaches ``root``."""
    for start in last_idx:
        seen = set()
        v = start
        while v != root:
            if v in seen:
                return False
            seen.add(v)
            v = edges[v][last_idx[v]]
    return True


def n_mask(seq: str) -> str:
    """Replace every base with N (unknown base)."""
    return "N" * len(seq)


def perturb_region(seq: str, kind: PerturbationType, rng: np.random.Generator) -> str:
    """Apply one perturbation to an entire region sequence."""
    if kind is PerturbationType.DINUC_SHUFFLE:
        return dinucleotide_shuffle(seq, rng)
    if kind is PerturbationType.GC_SHUFFLE:
        return mononucleotide_shuffle(seq, rng)
    if kind is PerturbationType.N_MASK:
        return n_mask(seq)
    raise ValueError(f"Unknown perturbation type: {kind!r}")


def apply_perturbation(
    sequence: str, start: int, end: int, kind: PerturbationType, rng: np.random.Generator
) -> str:
    """Return ``sequence`` with ``sequence[start:end]`` perturbed (0-based, end-exclusive)."""
    if not 0 <= start < end <= len(sequence):
        raise ValueError(f"Region [{start}, {end}) is outside sequence of length {len(sequence)}")
    region = perturb_region(sequence[start:end], kind, rng)
    return sequence[:start] + region + sequence[end:]


# --- sequence statistics used for QC display and tests ---------------------------


def gc_fraction(seq: str) -> float:
    """GC fraction among non-N bases (0.0 if there are none)."""
    counts = Counter(seq)
    acgt = sum(counts[b] for b in "ACGT")
    return (counts["G"] + counts["C"]) / acgt if acgt else 0.0


def dinucleotide_counts(seq: str) -> Counter:
    return Counter(seq[i : i + 2] for i in range(len(seq) - 1))
