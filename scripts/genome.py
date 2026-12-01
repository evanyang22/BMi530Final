"""Genomic coordinates, gene annotations, and reference DNA."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np
import pandas as pd
import requests


GENOME_ASSEMBLY = "hg38"

GENCODE_FEATHER_URL = (
    "https://storage.googleapis.com/alphagenome/reference/gencode/hg38/"
    "gencode.v46.annotation.gtf.gz.feather"
)
GENCODE_FEATHER_NAME = "gencode.v46.annotation.gtf.gz.feather"
GENCODE_COMPACT_NAME = "gencode.v46.genes_exons.parquet"

UCSC_API_URL = "https://api.genome.ucsc.edu"


def cache_dir() -> Path:
    """Reuse an existing index, or place new downloads in the project's cache."""
    project = Path(__file__).resolve().parents[1]
    path = project / ".cache"
    override = os.getenv("BMI530_CACHE")
    if override:
        path = Path(override).expanduser()
    elif not (path / GENCODE_COMPACT_NAME).is_file():
        existing = (project / ".venv" / "bmi530-cache", Path.home() / ".cache" / "bmi530")
        path = next((p for p in existing if (p / GENCODE_COMPACT_NAME).is_file()), path)
    path.mkdir(parents=True, exist_ok=True)
    return path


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


STANDARD_CHROMS = [f"chr{c}" for c in [*range(1, 23), "X", "Y"]]


class GeneAnnotation:
    """Gene and exon lookup backed by the GENCODE v46 (hg38) annotation."""

    def __init__(self, genes: pd.DataFrame, exons: pd.DataFrame):
        # genes: gene_id, gene_name, gene_type, Chromosome, Start, End, Strand
        # exons: gene_id, Start, End (0-based, end-exclusive)
        self.genes = genes.reset_index(drop=True)
        self.exons = exons
        self._exons_by_gene = exons.groupby("gene_id", sort=False)
        self._names_upper = self.genes["gene_name"].str.upper()

    # --- construction -----------------------------------------------------------

    @classmethod
    def from_gtf_dataframe(cls, gtf: pd.DataFrame) -> GeneAnnotation:
        gtf = gtf[gtf["Chromosome"].isin(STANDARD_CHROMS)]
        genes = gtf.loc[
            gtf["Feature"] == "gene",
            ["gene_id", "gene_name", "gene_type", "Chromosome", "Start", "End", "Strand"],
        ].copy()
        genes["Strand"] = genes["Strand"].astype(str)
        exons = (
            gtf.loc[gtf["Feature"] == "exon", ["gene_id", "Start", "End"]]
            .drop_duplicates()
            .reset_index(drop=True)
        )
        return cls(genes, exons)

    @classmethod
    def load_gencode(cls) -> GeneAnnotation:
        """Load the annotation, downloading and compacting it on first use."""
        cache = cache_dir()
        compact = cache / GENCODE_COMPACT_NAME
        if compact.exists():
            return cls._from_compact(compact)

        full = cache / GENCODE_FEATHER_NAME
        if not full.exists():
            _download(GENCODE_FEATHER_URL, full)
        import pyarrow.feather as feather

        table = feather.read_table(
            full,
            columns=["Chromosome", "Start", "End", "Strand", "Feature", "gene_id", "gene_name", "gene_type"],
        )
        annotation = cls.from_gtf_dataframe(table.to_pandas())
        annotation._save_compact(compact)
        del table
        full.unlink(missing_ok=True)  # the ~9 MB compact file is all we need from now on
        return annotation

    def _save_compact(self, path: Path) -> None:
        genes = self.genes.assign(kind="gene")
        exons = self.exons.assign(kind="exon")
        pd.concat([genes, exons], ignore_index=True).to_parquet(path, index=False)

    @classmethod
    def _from_compact(cls, path: Path) -> GeneAnnotation:
        df = pd.read_parquet(path)
        genes = df[df["kind"] == "gene"].drop(columns="kind")
        exons = df.loc[df["kind"] == "exon", ["gene_id", "Start", "End"]]
        return cls(genes, exons)

    # --- queries ----------------------------------------------------------------

    def search(self, query: str, limit: int = 50) -> list[str]:
        """Gene symbols matching ``query``: exact match first, then prefix, then substring."""
        q = query.strip().upper()
        if not q:
            return []
        names = self._names_upper
        exact = self.genes.loc[names == q, "gene_name"]
        prefix = self.genes.loc[names.str.startswith(q) & (names != q), "gene_name"]
        contains = self.genes.loc[names.str.contains(q, regex=False) & ~names.str.startswith(q), "gene_name"]
        prefix = prefix.loc[prefix.str.len().sort_values(kind="stable").index]
        out = list(dict.fromkeys([*exact, *prefix, *contains]))
        return out[:limit]

    def gene(self, symbol: str) -> GeneInfo:
        """Look up a gene by symbol, preferring protein-coding entries if the name is reused."""
        rows = self.genes[self._names_upper == symbol.strip().upper()]
        if rows.empty:
            raise KeyError(f"Gene {symbol!r} not found in GENCODE annotation")
        rows = rows.assign(_pc=rows["gene_type"] != "protein_coding").sort_values("_pc", kind="stable")
        r = rows.iloc[0]
        return GeneInfo(
            gene_id=r["gene_id"],
            gene_name=r["gene_name"],
            chrom=r["Chromosome"],
            start=int(r["Start"]),
            end=int(r["End"]),
            strand=str(r["Strand"]),
            gene_type=r["gene_type"],
        )

    def merged_exons(self, gene_id: str) -> list[tuple[int, int]]:
        """Union of all exons of a gene (across transcripts), as sorted non-overlapping intervals."""
        try:
            ex = self._exons_by_gene.get_group(gene_id)
        except KeyError:
            return []
        return merge_intervals(zip(ex["Start"].astype(int), ex["End"].astype(int)))

def merge_intervals(intervals) -> list[tuple[int, int]]:
    merged: list[list[int]] = []
    for s, e in sorted(intervals):
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return [(s, e) for s, e in merged]


def interval_mask(intervals, window: GenomicRegion) -> np.ndarray:
    """Boolean mask over window positions covered by any interval."""
    mask = np.zeros(window.length, dtype=bool)
    for s, e in intervals:
        lo, hi = max(s, window.start) - window.start, min(e, window.end) - window.start
        if lo < hi:
            mask[lo:hi] = True
    return mask


def _download(url: str, dest: Path) -> None:
    tmp = dest.with_suffix(dest.suffix + ".part")
    with requests.get(url, stream=True, timeout=60) as resp:
        resp.raise_for_status()
        with open(tmp, "wb") as fh:
            for chunk in resp.iter_content(chunk_size=1 << 20):
                fh.write(chunk)
    tmp.replace(dest)


# --- sequence retrieval ----------------------------------------------------------


class SequenceProvider(Protocol):
    def fetch(self, region: GenomicRegion) -> str:
        """Uppercase reference sequence for ``region`` (length == region.length)."""
        ...


class UCSCSequenceProvider:
    """Fetches hg38 sequence from the UCSC Genome Browser REST API.

    Positions beyond the chromosome ends are padded with N so the returned
    sequence always has exactly ``region.length`` bases.
    """

    def __init__(self, genome: str = GENOME_ASSEMBLY, base_url: str = UCSC_API_URL):
        self.genome = genome
        self.base_url = base_url
        self._chrom_sizes: dict[str, int] | None = None
        self._session = requests.Session()

    def chrom_sizes(self) -> dict[str, int]:
        if self._chrom_sizes is None:
            resp = self._session.get(f"{self.base_url}/list/chromosomes", params={"genome": self.genome}, timeout=60)
            resp.raise_for_status()
            self._chrom_sizes = {k: int(v) for k, v in resp.json()["chromosomes"].items()}
        return self._chrom_sizes

    def fetch(self, region: GenomicRegion) -> str:
        size = self.chrom_sizes().get(region.chrom)
        if size is None:
            raise KeyError(f"Unknown chromosome {region.chrom} in {self.genome}")
        start, end = max(region.start, 0), min(region.end, size)
        dna = ""
        if start < end:
            resp = self._session.get(
                f"{self.base_url}/getData/sequence",
                params={"genome": self.genome, "chrom": region.chrom, "start": start, "end": end},
                timeout=120,
            )
            resp.raise_for_status()
            dna = resp.json()["dna"].upper()
        seq = "N" * (start - region.start) + dna + "N" * (region.end - end)
        if len(seq) != region.length:
            raise RuntimeError(f"UCSC returned {len(dna)} bp for {region.to_ucsc()}, expected {end - start}")
        # AlphaGenome only accepts ACGTN; map any IUPAC ambiguity codes to N.
        return seq.translate(_NON_ACGT_TO_N)


_NON_ACGT_TO_N = str.maketrans({c: "N" for c in "RYKMSWBDHV"})
