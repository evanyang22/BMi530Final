"""Run the Perturbation Lab dashboard with `uv run app.py`."""

from __future__ import annotations

import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, replace
from functools import lru_cache
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import numpy as np

from scripts.experiment import (
    CONTEXT_WINDOWS,
    AlphaGenomeClient,
    ExperimentParameters,
    ExperimentResult,
    ExperimentRunner,
    PerturbationType,
    load_api_key,
)
from scripts.genome import (
    GeneAnnotation,
    GeneInfo,
    GenomicRegion,
    UCSCSequenceProvider,
    region_relative_to_tss,
)
from scripts.results import ResultsProcessor, bin_mean


STATIC = Path(__file__).resolve().with_name("web") / "static"
ASSET_TYPES = {"js": "text/javascript", "css": "text/css"}
COMPARISON_BANDS = (("near", (1, 501, 1001, 1501)), ("far", (5001, 10001, 15001, 20001)))
COMPARISON_WIDTH = 500
SHUFFLE_REPLICATES = 5
DEFAULT_EXPERIMENT = {
    "gene": "TP53", "cell": "EFO:0002067", "window": "100 KB",
    "preset": "tss", "upstream": COMPARISON_WIDTH, "downstream": -COMPARISON_BANDS[0][1][0],
    "perturbation": PerturbationType.N_MASK.value, "coordinates": "",
}
ZOOMS = {"window": "Context window", "gene": "Gene body", "region": "Perturbed region ± flank"}
ANNOTATION_LOCK = Lock()


@lru_cache(maxsize=1)
def _load_annotation() -> GeneAnnotation:
    return GeneAnnotation.load_gencode()


def annotation() -> GeneAnnotation:
    with ANNOTATION_LOCK:
        return _load_annotation()


def search_genes(query: str) -> list[str]:
    return annotation().search(query)


def target_gene(symbol: str) -> tuple[GeneInfo, list[tuple[int, int]]]:
    index = annotation()
    try:
        gene = index.gene(symbol)
    except KeyError:
        raise ValueError(f"Gene {symbol!r} was not found in the annotation.") from None
    return gene, index.merged_exons(gene.gene_id)


@lru_cache(maxsize=4)
def _live_cell_types(key: str):
    return AlphaGenomeClient(key).rna_seq_cell_types()


def cell_types(key: str | None) -> list[dict]:
    if not key:
        raise ValueError("Enter your AlphaGenome API key to load the cell types.")
    return json.loads(_live_cell_types(key).to_json(orient="records"))


def region_data(region: GenomicRegion) -> dict:
    return asdict(region) | {"label": region.to_ucsc(), "length": region.length}


def whole_number(data: dict, field: str, label: str, default: int) -> int:
    value = data.get(field, default)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"Enter a whole number for {label}.")
    return value


def make_design(data: dict, key: str | None = None, *, for_run: bool = False):
    gene, exons = target_gene(str(data.get("gene", "")))
    try:
        length = CONTEXT_WINDOWS[data["window"]]
        perturbation = PerturbationType(data["perturbation"])
    except (KeyError, ValueError):
        raise ValueError("Choose a supported context window and perturbation type.") from None
    preset = data.get("preset", "tss")
    cell_id = str(data.get("cell", ""))
    cell_name = ""
    if for_run and cell_id:
        match = next((item for item in cell_types(key) if item["ontology_curie"] == cell_id), None)
        if not match:
            raise ValueError("Choose a cell type available for this model.")
        cell_name = str(match["biosample_name"])
    replicates = SHUFFLE_REPLICATES if perturbation.is_stochastic else 1
    params = ExperimentParameters(gene, cell_id, cell_name, length, gene.region, perturbation, replicates)
    notes = []
    if preset == "gene":
        region = params.window.intersect(gene.region) or gene.region
        if region != gene.region:
            notes.append("The gene extends beyond the context window. The perturbation stops at the window edge.")
    elif preset == "custom" and data.get("coordinates"):
        region = GenomicRegion.parse(str(data["coordinates"]))
    elif preset == "tss" or preset == "custom":
        up = whole_number(data, "upstream", "upstream bases", 2000)
        down = whole_number(data, "downstream", "downstream bases", 500)
        region = region_relative_to_tss(gene, up, down)
    else:
        raise ValueError("Choose a valid region preset.")
    params = replace(params, region=region)
    errors = params.validate()
    public = {
        "gene": asdict(gene) | {"tss": gene.tss, "label": gene.region.to_ucsc()},
        "window": region_data(params.window), "region": region_data(region), "exons": exons,
        "calls": 1 + params.effective_replicates, "notes": notes, "errors": errors,
    }
    return params, exons, public


def comparison_intervals(gene):
    for group, offsets in COMPARISON_BANDS:
        for offset in offsets:
            yield group, offset, region_relative_to_tss(gene, offset + COMPARISON_WIDTH - 1, -offset)


def comparison_design(data, key=None, *, for_run=False):
    if not data.get("gene") or not data.get("cell"):
        raise ValueError("Choose a gene and cell type in Single region.")
    base, exons, design = make_design({
        **data, "preset": "tss", "upstream": COMPARISON_WIDTH, "downstream": -1,
    }, key, for_run=for_run)
    if design["errors"]:
        raise ValueError(" ".join(design["errors"]))
    intervals = list(comparison_intervals(base.gene))
    if any(not base.window.contains(region) for _, _, region in intervals):
        raise ValueError("The eight upstream regions do not fit the selected context window.")

    gene = base.gene
    inside = base.window.intersect(gene.region)
    plans = [replace(base, region=region) for _, _, region in intervals]
    preview = {
        "gene": asdict(gene) | {"tss": gene.tss}, "exons": exons,
        "calls": 1 + len(plans) * base.effective_replicates,
        "geneFraction": inside.length / gene.region.length if inside else 0,
        "regions": [
            {"index": index, "offset": offset, "interval": region_data(region),
             "coordinates": region.to_ucsc(), "group": group}
            for index, (group, offset, region) in enumerate(intervals)
        ],
    }
    return plans, exons, preview


def run_regions(plans, key: str, progress=None):
    runner = ExperimentRunner(AlphaGenomeClient(key), UCSCSequenceProvider())
    return runner.run_regions(plans, progress)


@dataclass
class Job:
    phase: str = "queued"
    progress: float = 0
    message: str = "Queued"
    result: ExperimentResult | None = None
    exons: list[tuple[int, int]] | None = None
    comparison: list[ExperimentResult] | None = None

    def status(self) -> dict:
        return {"phase": self.phase, "progress": self.progress, "message": self.message}


class Experiments:
    def __init__(self):
        self.jobs: dict[str, Job] = {}
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="experiment")
        self.lock = Lock()

    def start(self, params, exons, key, *, comparison=False) -> str:
        with self.lock:
            self.check_capacity()
            for job_id, job in list(self.jobs.items()):
                if len(self.jobs) < 4:
                    break
                if job.phase in {"done", "error"}:
                    del self.jobs[job_id]
            job_id = uuid4().hex
            job = self.jobs[job_id] = Job(exons=exons)
        self.pool.submit(self._run, job, params, key, comparison)
        return job_id

    def check_capacity(self):
        active = {"queued", "running"}
        if sum(job.phase in active for job in self.jobs.values()) >= 2:
            raise ValueError("Two experiments are active. Wait for one to finish before starting another.")

    def get(self, job_id: str) -> Job:
        with self.lock:
            if job_id not in self.jobs:
                raise LookupError("This result has expired. Run the experiment again.")
            return self.jobs[job_id]

    @staticmethod
    def _run(job, params, key, comparison):
        job.phase = "running"
        def report(fraction, message):
            job.progress, job.message = fraction, message

        try:
            results = run_regions(params if comparison else [params], key, report)
            ResultsProcessor(results[0], job.exons)
        except Exception as error:
            job.message = public_error(error, key)
            job.phase = "error"
        else:
            if comparison:
                job.comparison = results
            else:
                job.result = results[0]
            job.progress = 1
            job.message = "Prediction complete"
            job.phase = "done"


def public_error(error: Exception, key: str | None = None) -> str:
    message = str(error) or type(error).__name__
    if key:
        message = message.replace(key, "[redacted]")
    return message[:500]


def comparison_region(job: Job, index: int) -> Job:
    if job.comparison is None:
        raise ValueError("The comparison has not finished.")
    if not 0 <= index < len(job.comparison):
        raise ValueError("Choose an available comparison region.")
    return replace(job, result=job.comparison[index])


def comparison_payload(job: Job, track: str | None, track_label: str | None = None) -> dict:
    regions = []
    for group, offsets in COMPARISON_BANDS:
        for offset in offsets:
            index = len(regions)
            proc, _, choices, _ = select_result(comparison_region(job, index), track, "window", track_label)
            replicates = proc.replicate_summary()
            baseline = float(replicates["reference_exon_sum"].iloc[0])
            perturbed = replicates["perturbed_exon_sum"]
            params = proc.result.params
            regions.append({
                "index": index, "group": group, "offset": offset, "coordinates": params.region.to_ucsc(),
                "interval": region_data(params.region),
                "fraction": float(perturbed.mean()) / baseline if baseline > 0 else None,
                "replicateFractions": (perturbed / baseline).tolist()
                if baseline > 0 and params.perturbation.is_stochastic else None,
            })
    medians = {}
    for group, _ in COMPARISON_BANDS:
        values = [region["fraction"] for region in regions if region["group"] == group and region["fraction"] is not None]
        medians[group] = float(np.median(values)) if values else None
    gene = params.gene
    return {"regions": regions, "tracks": choices, "track": proc.track_index, "medians": medians,
            "gene": asdict(gene) | {"tss": gene.tss}, "exons": job.exons,
            "cellType": params.cell_type_name, "method": params.perturbation.value,
            "nReplicates": params.effective_replicates,
            "windowLabel": next(label for label, length in CONTEXT_WINDOWS.items() if length == proc.result.window.length),
            "geneFraction": proc.gene_fraction_in_window(),
            "model": proc.result.model_name, "width": COMPARISON_WIDTH}


def select_result(job: Job, track: str | None, zoom: str, track_label: str | None = None):
    if job.result is None:
        raise ValueError("The experiment has not finished.")
    processor = ResultsProcessor(job.result, job.exons)
    choices = processor.track_options()
    if track is not None:
        track_index = int(track)
        labels = dict(choices)
        if track_label is None and track_index not in labels:
            raise ValueError("Choose an available RNA-seq track.")
        if track_index in labels and (track_label is None or labels[track_index] == track_label):
            processor = ResultsProcessor(job.result, job.exons, track_index)
    params = job.result.params
    window = job.result.window
    views = {"window": window}
    gene = window.intersect(params.gene.region)
    if gene:
        views["gene"] = gene
    pad = max(2000, params.region.length // 2)
    locus = window.intersect(GenomicRegion(params.region.chrom, params.region.start - pad, params.region.end + pad))
    if locus:
        views["region"] = locus
    if zoom not in views:
        raise ValueError("Choose an available zoom.")
    return processor, views[zoom], choices, views


def result_payload(job: Job, track: str | None, zoom: str, track_label: str | None = None) -> dict:
    proc, view, choices, views = select_result(job, track, zoom, track_label)
    start = view.start - proc.result.window.start
    stop = view.end - proc.result.window.start
    n_bins = 1100
    x, reference = bin_mean(proc.reference[start:stop], n_bins)
    matrix = proc.perturbed_matrix[:, start:stop]
    mean = matrix.mean(axis=0)
    sd = matrix.std(axis=0, ddof=1) if len(matrix) > 1 else np.zeros_like(mean)
    _, perturbed = bin_mean(mean, n_bins)
    _, variation = bin_mean(sd, n_bins)
    return {
        "summary": proc.gene_summary(),
        "replicates": json.loads(proc.replicate_summary().to_json(orient="records", double_precision=12)),
        "qc": proc.result.qc,
        "tracks": choices,
        "track": proc.track_index,
        "zooms": {id_: ZOOMS[id_] for id_ in views},
        "zoom": zoom,
        "view": region_data(view),
        "region": region_data(proc.result.params.region),
        "gene": asdict(proc.result.params.gene) | {"tss": proc.result.params.gene.tss},
        "exons": proc.exons,
        "x": (x + view.start).tolist(),
        "reference": np.round(reference, decimals=5).tolist(),
        "perturbed": np.round(perturbed, decimals=5).tolist(),
        "sd": np.round(variation, decimals=5).tolist(),
    }


JOBS = Experiments()


# HTTP routes


class Dashboard(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass  # The lab is local. Avoid logging request headers or values.

    def send_content(self, content: bytes, mime: str, status=HTTPStatus.OK):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, data, status=HTTPStatus.OK):
        body = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_content(body, "application/json; charset=utf-8", status)

    def api_key(self):
        scheme, _, value = self.headers.get("Authorization", "").partition(" ")
        return (value.strip() if scheme.lower() == "bearer" else "") or load_api_key()

    def check_host(self):
        port = self.server.server_port
        if self.headers.get("Host") not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            raise ValueError("Open the dashboard using the localhost URL from your terminal.")

    def handle_error(self, error, key=None):
        if isinstance(error, (BrokenPipeError, ConnectionResetError)):
            return
        if isinstance(error, LookupError) and not isinstance(error, KeyError):
            status = HTTPStatus.NOT_FOUND
        elif isinstance(error, (ValueError, TypeError, KeyError)):
            status = HTTPStatus.BAD_REQUEST
        else:
            status = HTTPStatus.BAD_GATEWAY
        self.send_json({"error": public_error(error, key)}, status)

    def do_GET(self):
        key = None
        try:
            self.check_host()
            url = urlsplit(self.path)
            path = url.path
            query = {name: values[0] for name, values in parse_qs(url.query).items()}
            if path == "/":
                self.send_content((STATIC / "index.html").read_bytes(), "text/html; charset=utf-8")
                return
            asset_match = re.fullmatch(r"/assets/([\w-]+\.(js|css))", path)
            if asset_match:
                filename, extension = asset_match.groups()
                asset = STATIC / "assets" / filename
                if not asset.is_file():
                    raise LookupError("This asset is unavailable.")
                self.send_content(asset.read_bytes(), f"{ASSET_TYPES[extension]}; charset=utf-8")
                return
            if path == "/api/state":
                self.send_json({
                    "hasKey": bool(load_api_key()),
                    "windows": CONTEXT_WINDOWS,
                    "perturbations": {kind.value: kind.label for kind in PerturbationType},
                    "defaultExperiment": DEFAULT_EXPERIMENT,
                })
                return
            if path == "/api/genes":
                self.send_json(search_genes(query.get("q", "")))
                return
            if path == "/api/cell-types":
                key = self.api_key()
                self.send_json(cell_types(key))
                return
            parts = path.strip("/").split("/")
            if len(parts) >= 3 and parts[0] == "api" and parts[1] in {"runs", "comparisons"}:
                self.send_run(parts[2:], query, comparison=parts[1] == "comparisons")
                return
            raise LookupError("This page is unavailable.")
        except Exception as error:
            self.handle_error(error, key)

    def send_run(self, parts, query, *, comparison=False):
        run_id, *route = parts
        job = JOBS.get(run_id)
        track, zoom = query.get("track"), query.get("zoom", "window")
        if comparison and route == ["summary"]:
            self.send_json(comparison_payload(job, track, query.get("trackLabel")))
            return
        if not route:
            self.send_json(job.status())
        elif route == ["result"]:
            if comparison:
                job = comparison_region(job, int(query.get("region", 0)))
            self.send_json(result_payload(job, track, zoom, query.get("trackLabel")))
        else:
            raise LookupError("This result is unavailable.")

    def do_POST(self):
        key = None
        try:
            self.check_host()
            if self.path not in {"/api/design", "/api/runs", "/api/comparisons", "/api/comparisons/design"}:
                raise LookupError("This endpoint is unavailable.")
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 16_384 or self.headers.get_content_type() != "application/json":
                raise ValueError("Send the experiment settings as JSON.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Send a JSON object with the experiment settings.")
            running = self.path in {"/api/runs", "/api/comparisons"}
            if running:
                key = self.api_key()
                if not key:
                    raise ValueError("Enter your AlphaGenome API key before running an experiment.")
            comparison = self.path.startswith("/api/comparisons")
            if comparison:
                params, exons, design = comparison_design(data, key, for_run=running)
            else:
                params, exons, design = make_design(data, key, for_run=running)
            if not running:
                self.send_json(design)
            elif design.get("errors"):
                raise ValueError(" ".join(design["errors"]))
            else:
                run_id = JOBS.start(params, exons, key, comparison=comparison)
                self.send_json({"id": run_id}, HTTPStatus.ACCEPTED)
        except Exception as error:
            self.handle_error(error, key)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8501, help="Local port (default: 8501)")
    args = parser.parse_args()
    try:
        with ThreadingHTTPServer(("127.0.0.1", args.port), Dashboard) as server:
            print(f"Perturbation Lab  http://127.0.0.1:{server.server_port}", flush=True)
            print("Press Control+C to stop.", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        print("\nPerturbation Lab stopped.")
    except OSError as error:
        parser.exit(1, f"Could not start on port {args.port}: {error}. Try uv run app.py --port 8502.\n")
    finally:
        JOBS.pool.shutdown(wait=False, cancel_futures=True)


if __name__ == "__main__":
    main()
