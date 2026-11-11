"""Application-wide constants and configuration helpers."""

from __future__ import annotations

import os
from pathlib import Path

# Context windows accepted by AlphaGenome (sequence lengths must match exactly).
CONTEXT_WINDOWS: dict[str, int] = {
    "16 KB": 2**14,
    "100 KB": 2**17,
    "500 KB": 2**19,
    "1 MB": 2**20,
}
DEFAULT_WINDOW_LABEL = "1 MB"

GENOME_ASSEMBLY = "hg38"

GENCODE_FEATHER_URL = (
    "https://storage.googleapis.com/alphagenome/reference/gencode/hg38/"
    "gencode.v46.annotation.gtf.gz.feather"
)
GENCODE_FEATHER_NAME = "gencode.v46.annotation.gtf.gz.feather"
GENCODE_COMPACT_NAME = "gencode.v46.genes_exons.parquet"

UCSC_API_URL = "https://api.genome.ucsc.edu"

API_KEY_ENV_VAR = "ALPHAGENOME_API_KEY"

MAX_REPLICATES = 10


def cache_dir() -> Path:
    """Directory for downloaded reference files (kept outside OneDrive by default)."""
    path = Path(os.environ.get("BMI530_CACHE", Path.home() / ".cache" / "bmi530"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def load_api_key() -> str | None:
    """Return the AlphaGenome API key from the environment or a local .env file."""
    try:
        from dotenv import find_dotenv, load_dotenv

        load_dotenv(find_dotenv(usecwd=True), override=False)
    except ImportError:  # python-dotenv is optional
        pass
    key = os.environ.get(API_KEY_ENV_VAR, "").strip()
    return key or None
