"""Experiment definition: perturbation types, genomic regions, and parameters.

Corresponds to ``DefineExperimentType`` and ``DefineParameters`` in the design.
Internally every coordinate is 0-based and end-exclusive (like BED and
AlphaGenome's ``genome.Interval``). The GUI shows 1-based inclusive coordinates
(like the UCSC browser); ``GenomicRegion.parse``/``to_ucsc`` convert between the two.
"""

from __future__ import annotations

import enum
import re
from dataclasses import dataclass

from bmi530.config import CONTEXT_WINDOWS, MAX_REPLICATES


class PerturbationType(enum.Enum):
    DINUC_SHUFFLE = "dinucleotide_shuffle"
    GC_SHUFFLE = "gc_shuffle"
    N_MASK = "n_mask"

    @property
    def label(self) -> str:
        return {
            PerturbationType.DINUC_SHUFFLE: "Dinucleotide shuffle",
            PerturbationType.GC_SHUFFLE: "GC shuffle (mononucleotide)",
            PerturbationType.N_MASK: "N-masking",
        }[self]

    @property
    def description(self) -> str:
        return {
            PerturbationType.DINUC_SHUFFLE: (
                "Shuffles the region while keeping every dinucleotide (2-mer) count. "
                "Destroys motifs but keeps GC% and CpG content."
            ),
            PerturbationType.GC_SHUFFLE: (
                "Randomly permutes bases in the region. Keeps exact base composition "
                "(GC%) but not dinucleotide structure such as CpGs."
            ),
            PerturbationType.N_MASK: (
                "Replaces the region with N (unknown bases), removing its sequence "
                "information entirely. Deterministic, so only one run is made."
            ),
        }[self]

    @property
    def is_stochastic(self) -> bool:
        return self is not PerturbationType.N_MASK


_REGION_RE = re.compile(r"^\s*(chr[\w.]+)\s*:\s*([\d,]+)\s*-\s*([\d,]+)\s*$", re.IGNORECASE)


@dataclass(frozen=True)
class GenomicRegion:
    """A 0-based, end-exclusive interval on one chromosome."""

    chrom: str
    start: int
    end: int

    def __post_init__(self):
        if self.end < self.start:
            raise ValueError(f"Region end ({self.end}) is before start ({self.start})")

    @property
    def length(self) -> int:
        return self.end - self.start

    def contains(self, other: GenomicRegion) -> bool:
        return self.chrom == other.chrom and self.start <= other.start and other.end <= self.end

    def intersect(self, other: GenomicRegion) -> GenomicRegion | None:
        if self.chrom != other.chrom:
            return None
        start, end = max(self.start, other.start), min(self.end, other.end)
        return GenomicRegion(self.chrom, start, end) if start < end else None

    def to_ucsc(self) -> str:
        """1-based inclusive string, e.g. ``chr7:1,001-2,000``."""
        return f"{self.chrom}:{self.start + 1:,}-{self.end:,}"

    @classmethod
    def parse(cls, text: str) -> GenomicRegion:
        """Parse a 1-based inclusive ``chr:start-end`` string."""
        m = _REGION_RE.match(text)
        if not m:
            raise ValueError(f"Could not parse region {text!r}; expected e.g. chr7:55,019,017-55,020,000")
        chrom = m.group(1)
        chrom = "chr" + chrom[3:]  # normalise "Chr"/"CHR" prefix
        start1 = int(m.group(2).replace(",", ""))
        end1 = int(m.group(3).replace(",", ""))
        if start1 < 1 or end1 < start1:
            raise ValueError(f"Invalid coordinates in {text!r}")
        return cls(chrom, start1 - 1, end1)


@dataclass(frozen=True)
class GeneInfo:
    gene_id: str
    gene_name: str
    chrom: str
    start: int  # 0-based
    end: int  # exclusive
    strand: str  # "+" or "-"
    gene_type: str = ""

    @property
    def tss(self) -> int:
        """0-based position of the first transcribed base."""
        return self.start if self.strand == "+" else self.end - 1

    @property
    def region(self) -> GenomicRegion:
        return GenomicRegion(self.chrom, self.start, self.end)


def window_around_tss(gene: GeneInfo, length: int) -> GenomicRegion:
    """Context window of ``length`` bp centred on the gene's TSS."""
    start = gene.tss - length // 2
    return GenomicRegion(gene.chrom, start, start + length)


class RegionPreset(enum.Enum):
    RELATIVE_TO_TSS = "Relative to TSS"
    GENE_BODY = "Gene body"
    CUSTOM = "Custom coordinates"


def region_relative_to_tss(gene: GeneInfo, upstream: int, downstream: int) -> GenomicRegion:
    """Region from ``upstream`` bp 5' of the TSS to ``downstream`` bp 3' of it (strand-aware).

    ``upstream=2000, downstream=500`` gives a typical promoter (TSS -2 kb / +500 bp).
    Either value may be negative to shift the region entirely to one side.
    """
    if gene.strand == "+":
        start, end = gene.tss - upstream, gene.tss + downstream + 1
    else:
        start, end = gene.tss - downstream, gene.tss + upstream + 1
    if end <= start:
        raise ValueError("Upstream + downstream must cover at least 1 bp")
    return GenomicRegion(gene.chrom, start, end)


@dataclass(frozen=True)
class ExperimentParameters:
    gene: GeneInfo
    ontology_curie: str
    cell_type_name: str
    window_length: int
    region: GenomicRegion
    perturbation: PerturbationType
    n_replicates: int = 1
    seed: int = 0

    @property
    def window(self) -> GenomicRegion:
        return window_around_tss(self.gene, self.window_length)

    @property
    def effective_replicates(self) -> int:
        return self.n_replicates if self.perturbation.is_stochastic else 1

    def region_offsets(self) -> tuple[int, int]:
        """Region position within the window sequence (0-based, end-exclusive)."""
        return self.region.start - self.window.start, self.region.end - self.window.start

    def validate(self) -> list[str]:
        """Return a list of human-readable problems (empty if the experiment is valid)."""
        errors = []
        if self.window_length not in CONTEXT_WINDOWS.values():
            errors.append(f"Context window {self.window_length} bp is not supported by AlphaGenome.")
        if not self.ontology_curie:
            errors.append("Select a cell type.")
        if self.region.chrom != self.gene.chrom:
            errors.append(
                f"Perturbation region is on {self.region.chrom} but {self.gene.gene_name} is on {self.gene.chrom}."
            )
        elif not self.window.contains(self.region):
            errors.append(
                f"Perturbation region {self.region.to_ucsc()} must lie inside the context window "
                f"{self.window.to_ucsc()}."
            )
        if self.region.length < 2:
            errors.append("Perturbation region must be at least 2 bp.")
        if not 1 <= self.n_replicates <= MAX_REPLICATES:
            errors.append(f"Replicates must be between 1 and {MAX_REPLICATES}.")
        return errors
