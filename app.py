"""Run the Perturbation Lab dashboard with `uv run app.py`."""

from __future__ import annotations

import argparse
import json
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
    MAX_REPLICATES,
    AlphaGenomeClient,
    DemoClient,
    ExperimentParameters,
    ExperimentResult,
    ExperimentRunner,
    PerturbationType,
    ReferencePrediction,
    load_api_key,
)
from scripts.genome import (
    GENCODE_COMPACT_NAME,
    GeneAnnotation,
    GeneInfo,
    GenomicRegion,
    UCSCSequenceProvider,
    cache_dir,
    region_relative_to_tss,
)
from scripts.results import TRACK_THEMES, ResultsProcessor, bin_mean, figure_png, summary_figure, tracks_figure


WEB = Path(__file__).resolve().with_name("web")
VERSIONS = {"/": 1, "/v2": 2}
ASSETS = {
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/dashboard.js": ("dashboard.js", "text/javascript; charset=utf-8"),
    "/comparison.js": ("comparison.js", "text/javascript; charset=utf-8"),
    "/comparison.css": ("comparison.css", "text/css; charset=utf-8"),
    "/designs.css": ("designs.css", "text/css; charset=utf-8"),
    "/interpretation.js": ("interpretation.js", "text/javascript; charset=utf-8"),
    "/barlow-semibold.woff2": ("barlow-semibold.woff2", "font/woff2"),
}


# GENCODE v46 coordinates for the offline teaching example.
EXAMPLE_GENE = GeneInfo("ENSG00000141510.19", "TP53", "chr17", 7661778, 7687546, "-", "protein_coding")
EXAMPLE_EXONS = [(7661778, 7662014), (7665415, 7665531), (7665962, 7666244),
                 (7666901, 7667425), (7668401, 7670715), (7673206, 7673339),
                 (7673534, 7673608), (7673700, 7673837), (7674180, 7674290),
                 (7674525, 7674971), (7675052, 7675493), (7675993, 7676272),
                 (7676381, 7676622), (7677324, 7677578), (7685248, 7687546)]
EXAMPLE_INPUT = {
    "mode": "demo", "gene": "TP53", "cell": "EFO:0002067", "window": "16 KB",
    "preset": "tss", "upstream": 2000, "downstream": 500,
    "perturbation": PerturbationType.N_MASK.value, "replicates": 5, "seed": 0,
}
COMPARISON_BANDS = (("near", (1, 501, 1001, 1501)), ("far", (5001, 10001, 15001, 20001)))
COMPARISON_WIDTH = 500
SHUFFLE_REPLICATES = 3
SHUFFLE_SEED = 42
CLASSROOM_OFFSETS = {group: offsets[0] for group, offsets in COMPARISON_BANDS}
ZOOMS = {"window": "Context window", "gene": "Gene body", "region": "Perturbed region ± flank"}
ANNOTATION_LOCK = Lock()
PLOT_LOCK = Lock()


class ExampleSequence:
    def fetch(self, region: GenomicRegion) -> str:
        """Generate the same synthetic base at each coordinate in every window."""
        positions = np.arange(region.start, region.end, dtype=np.uint64)
        mixed = positions * np.uint64(0x9E3779B1)
        mixed ^= mixed >> 13
        probability = (mixed % 1000) / 1000
        offset = positions.astype(np.int64) - EXAMPLE_GENE.tss
        gc = np.full(region.length, 0.29)
        for center, spread, height in [(-4100, 660, 0.31), (-900, 340, 0.33),
                                        (320, 420, 0.48), (1450, 250, 0.35), (3800, 620, 0.31)]:
            gc += height * np.exp(-0.5 * ((offset - center) / spread) ** 2)
        choices = (probability >= gc).astype(int) * 2 + ((mixed >> 20) & 1).astype(int)
        return np.frombuffer(b"GCTA", dtype=np.uint8)[choices].tobytes().decode("ascii")


@lru_cache(maxsize=1)
def _load_annotation() -> GeneAnnotation:
    return GeneAnnotation.load_gencode()


def annotation() -> GeneAnnotation:
    with ANNOTATION_LOCK:
        return _load_annotation()


def demo_index_ready() -> bool:
    return (cache_dir() / GENCODE_COMPACT_NAME).is_file()


def search_genes(query: str, mode: str) -> list[str]:
    if not query.strip():
        return []
    if mode == "demo" and not demo_index_ready() and "TP53".startswith(query.strip().upper()):
        return ["TP53"]
    return annotation().search(query)


def target_gene(symbol: str, mode: str) -> tuple[GeneInfo, list[tuple[int, int]]]:
    if mode == "demo" and symbol.strip().upper() == "TP53":
        return EXAMPLE_GENE, EXAMPLE_EXONS
    index = annotation()
    try:
        gene = index.gene(symbol)
    except KeyError:
        raise ValueError(f"Gene {symbol!r} was not found in the annotation.") from None
    return gene, index.merged_exons(gene.gene_id)


@lru_cache(maxsize=4)
def _live_cell_types(key: str):
    return AlphaGenomeClient(key).rna_seq_cell_types()


def cell_types(mode: str, key: str | None) -> list[dict]:
    if mode == "demo":
        frame = DemoClient.CELL_TYPES
    else:
        if not key:
            raise ValueError("Enter your AlphaGenome API key to load the cell types.")
        frame = _live_cell_types(key)
    return json.loads(frame.to_json(orient="records"))


def region_data(region: GenomicRegion) -> dict:
    return asdict(region) | {"label": region.to_ucsc(), "length": region.length}


def whole_number(data: dict, field: str, label: str, default: int) -> int:
    value = data.get(field, default)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"Enter a whole number for {label}.")
    return value


def make_design(data: dict, key: str | None = None, *, for_run: bool = False):
    mode = data.get("mode", "demo")
    if mode not in {"demo", "live"}:
        raise ValueError("Choose Demo or AlphaGenome API.")
    gene, exons = target_gene(str(data.get("gene", "")), mode)
    try:
        length = CONTEXT_WINDOWS[data["window"]]
        perturbation = PerturbationType(data["perturbation"])
    except (KeyError, ValueError):
        raise ValueError("Choose a supported context window and perturbation type.") from None
    preset = data.get("preset", "tss")
    cell_id = str(data.get("cell", ""))
    cell_name = ""
    if for_run and cell_id:
        match = next((item for item in cell_types(mode, key) if item["ontology_curie"] == cell_id), None)
        if not match:
            raise ValueError("Choose a cell type available for this model.")
        cell_name = str(match["biosample_name"])
    replicates = whole_number(data, "replicates", "shuffle replicates", 5) if perturbation.is_stochastic else 1
    seed = whole_number(data, "seed", "the random seed", 0) if perturbation.is_stochastic else 0
    params = ExperimentParameters(gene, cell_id, cell_name, length, gene.region, perturbation, replicates, seed)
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
    if params.seed < 0:
        errors.append("Use a random seed of zero or higher.")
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
    requested = data.get("window")
    base, exons, _ = make_design({
        "mode": "live", "gene": data["gene"], "cell": data["cell"], "window": requested,
        "perturbation": PerturbationType.N_MASK.value, "preset": "tss",
        "upstream": COMPARISON_WIDTH, "downstream": -1,
    }, key, for_run=for_run)
    intervals = list(comparison_intervals(base.gene))
    if any(region.start < 0 for _, _, region in intervals):
        raise ValueError("The transcription start is too close to the chromosome edge for all eight upstream regions.")
    for label, length in CONTEXT_WINDOWS.items():
        if length < base.window_length:
            continue
        candidate = replace(base, window_length=length)
        if all(candidate.window.contains(region) for _, _, region in intervals):
            break
    else:
        raise ValueError("The eight upstream regions do not fit a supported context window.")

    gene = candidate.gene
    inside = candidate.window.intersect(gene.region)
    plans = [replace(candidate, region=region) for _, _, region in intervals]
    preview = {
        "gene": asdict(gene) | {"tss": gene.tss}, "exons": exons,
        "requestedWindow": requested, "windowLabel": label,
        "geneFraction": inside.length / gene.region.length if inside else 0,
        "regions": [
            {"index": index, "offset": offset, "interval": region_data(region),
             "coordinates": region.to_ucsc(), "group": group}
            for index, (group, offset, region) in enumerate(intervals)
        ],
    }
    return plans, exons, preview


def run_regions(plans, mode: str, key: str | None, progress=None, **reference_options):
    client = DemoClient() if mode == "demo" else AlphaGenomeClient(key)
    sequence = ExampleSequence() if mode == "demo" and plans[0].gene == EXAMPLE_GENE else UCSCSequenceProvider()
    results = ExperimentRunner(client, sequence).run_regions(plans, progress, **reference_options)
    for result in results:
        result.qc["sequence_source"] = "Synthetic teaching sequence" if isinstance(sequence, ExampleSequence) else "UCSC hg38"
    return results


@dataclass
class Job:
    phase: str = "queued"
    progress: float = 0
    message: str = "Queued"
    result: ExperimentResult | None = None
    exons: list[tuple[int, int]] | None = None
    comparison: list[ExperimentResult] | None = None
    reference: ReferencePrediction | None = None
    method_check: Job | None = None

    def status(self) -> dict:
        return {"phase": self.phase, "progress": self.progress, "message": self.message}


class Experiments:
    def __init__(self):
        self.jobs: dict[str, Job] = {}
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="experiment")
        self.lock = Lock()

    def start(self, params, exons, mode, key, *, comparison=False) -> str:
        with self.lock:
            self.check_capacity()
            for job_id, job in list(self.jobs.items()):
                if len(self.jobs) < 4:
                    break
                if job.phase in {"done", "error"} and not (job.method_check and job.method_check.phase in {"queued", "running"}):
                    del self.jobs[job_id]
            job_id = uuid4().hex
            job = self.jobs[job_id] = Job(exons=exons)
        self.pool.submit(self._run, job, params, mode, key, comparison)
        return job_id

    def check_capacity(self):
        active = {"queued", "running"}
        jobs = (task for job in self.jobs.values() for task in (job, job.method_check) if task is not None)
        if sum(task.phase in active for task in jobs) >= 2:
            raise ValueError("Two experiments are active. Wait for one to finish before starting another.")

    def start_method_check(self, run_id, key) -> Job:
        with self.lock:
            job = self.jobs.get(run_id)
            if job is None:
                raise LookupError("This result has expired. Run the comparison again.")
            if job.comparison is None or job.reference is None:
                raise ValueError("Finish the comparison before checking the method.")
            if job.method_check and job.method_check.phase != "error":
                return job.method_check
            self.check_capacity()
            plans = [replace(result.params, perturbation=PerturbationType.GC_SHUFFLE,
                             n_replicates=SHUFFLE_REPLICATES, seed=SHUFFLE_SEED) for result in job.comparison]
            check = job.method_check = Job(exons=job.exons)
            self.pool.submit(self._run, check, plans, "live", key, True, job.reference)
            return check

    def get(self, job_id: str) -> Job:
        with self.lock:
            if job_id not in self.jobs:
                raise LookupError("This result has expired. Run the experiment again.")
            return self.jobs[job_id]

    @staticmethod
    def _run(job, params, mode, key, comparison, shared_reference=None):
        job.phase = "running"
        def report(fraction, message):
            job.progress, job.message = fraction, message

        def remember(reference):
            job.reference = reference

        try:
            results = run_regions(params if comparison else [params], mode, key, report,
                                  shared_reference=shared_reference,
                                  remember_reference=remember if comparison and shared_reference is None else None)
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


@lru_cache(maxsize=1)
def example_job() -> Job:
    params, exons, _ = make_design(EXAMPLE_INPUT, for_run=True)
    result = run_regions([params], "demo", None)[0]
    return Job(phase="done", progress=1, message="Teaching example", result=result, exons=exons)


def comparison_region(job: Job, index: int) -> Job:
    if job.comparison is None:
        raise ValueError("The comparison has not finished.")
    if not 0 <= index < len(job.comparison):
        raise ValueError("Choose an available comparison region.")
    return replace(job, result=job.comparison[index])


def comparison_payload(job: Job, track: str | None) -> dict:
    check = job.method_check
    shuffled = check.comparison if check and check.phase == "done" else None
    regions = []
    for group, offsets in COMPARISON_BANDS:
        for offset in offsets:
            index = len(regions)
            proc, _, choices, _ = select_result(comparison_region(job, index), track, "window")
            metrics = proc.gene_summary()
            baseline = metrics["reference_exon_sum"]
            shuffle_values = None
            if shuffled is not None and baseline > 0:
                shuffled_proc = ResultsProcessor(shuffled[index], job.exons, proc.track_index)
                shuffle_values = (shuffled_proc.replicate_summary()["perturbed_exon_sum"] / baseline).tolist()
            regions.append({
                "index": index, "group": group, "offset": offset, "coordinates": metrics["region"],
                "interval": region_data(proc.result.params.region),
                "fraction": metrics["perturbed_exon_sum_mean"] / baseline if baseline > 0 else None,
                "shuffle": shuffle_values,
            })
    medians = {}
    for group, _ in COMPARISON_BANDS:
        values = [region["fraction"] for region in regions if region["group"] == group and region["fraction"] is not None]
        medians[group] = float(np.median(values)) if values else None
    shuffle_medians = None
    if shuffled is not None:
        shuffle_medians = {}
        for group, _ in COMPARISON_BANDS:
            values = [np.median(row["shuffle"]) for row in regions if row["group"] == group and row["shuffle"] is not None]
            shuffle_medians[group] = float(np.median(values)) if values else None
    gene = proc.result.params.gene
    return {"regions": regions, "tracks": choices, "track": proc.track_index, "medians": medians,
            "shuffleMedians": shuffle_medians, "methodCheck": check.status() if check else None,
            "gene": asdict(gene) | {"tss": gene.tss}, "exons": job.exons,
            "cellType": proc.result.params.cell_type_name,
            "windowLabel": next(label for label, length in CONTEXT_WINDOWS.items() if length == proc.result.window.length),
            "geneFraction": metrics["gene_fraction_in_window"],
            "model": metrics["model"], "width": COMPARISON_WIDTH}


def select_result(job: Job, track: str | None, zoom: str):
    if job.result is None:
        raise ValueError("The experiment has not finished.")
    processor = ResultsProcessor(job.result, job.exons)
    choices = processor.track_options()
    if track is not None:
        track_index = int(track)
        if track_index not in dict(choices):
            raise ValueError("Choose an available RNA-seq track.")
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


def result_payload(job: Job, track: str | None, zoom: str) -> dict:
    proc, view, choices, views = select_result(job, track, zoom)
    start = view.start - proc.result.window.start
    stop = view.end - proc.result.window.start
    n_bins = 1100
    ref = proc.reference[start:stop]
    matrix = proc.perturbed_matrix[:, start:stop]
    mean = matrix.mean(axis=0)
    sd = matrix.std(axis=0, ddof=1) if len(matrix) > 1 else np.zeros_like(mean)
    order = [ref, mean, sd]
    x, _ = bin_mean(ref, n_bins)
    binned = [np.round(bin_mean(values, n_bins)[1], decimals=5).tolist() for values in order]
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
        "reference": binned[0], "perturbed": binned[1], "sd": binned[2],
    }


def export_result(job: Job, name: str, track: str | None, zoom: str, bins: int, theme=None):
    proc, view, _, _ = select_result(job, track, zoom)
    params = proc.result.params
    stem = f"{params.gene.gene_name}_{params.perturbation.value}_{params.ontology_curie.replace(':', '')}"
    mimetype = "text/csv; charset=utf-8"
    if name == "tracks.csv":
        if bins not in {1, 32, 128, 1024}:
            raise ValueError("Choose a supported CSV bin size.")
        table = proc.track_table(bins)
        return table.to_csv(index=False).encode(), mimetype, f"{stem}_tracks_{bins}bp.csv"
    if name == "summary.csv":
        rows = proc.replicate_summary()
        rows = rows.assign(**{k: v for k, v in proc.gene_summary().items() if k not in rows})
        return rows.to_csv(index=False).encode(), mimetype, f"{stem}_summary.csv"
    if name == "experiment.json":
        data = proc.gene_summary() | {"qc": proc.result.qc}
        return json.dumps(data, indent=2).encode(), "application/json", f"{stem}_{name}"
    if name in {"tracks.png", "summary.png"}:
        with PLOT_LOCK:
            fig = tracks_figure(proc, view, theme=theme) if name == "tracks.png" else summary_figure(proc)
            content = figure_png(fig)
        return content, "image/png", f"{stem}_{name}"
    raise LookupError("This export format is unavailable.")


JOBS = Experiments()


# HTTP routes


class Dashboard(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass  # The lab is local. Avoid logging request headers or values.

    def send_content(self, content: bytes, mime: str, status=HTTPStatus.OK, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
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

    def send_dashboard(self, path):
        links = []
        for route, number in VERSIONS.items():
            current = ' aria-current="page"' if route == path else ""
            links.append(f'<a href="{route}"{current}>Version {number}</a>')
        html = (WEB / "index.html").read_text(encoding="utf-8")
        if path == "/v2":
            html = html.replace('data-live-only="false"', 'data-live-only="true" data-lab-theme="atlas"')
            html = html.replace("<title>Perturbation Lab · BMI530</title>", "<title>Genome Atlas · Perturbation Lab</title>")
            html = html.replace("</head>", '  <link rel="stylesheet" href="/comparison.css">\n'
                                '  <link rel="stylesheet" href="/designs.css">\n'
                                '  <script type="module" src="/comparison.js"></script>\n</head>')
            html = html.replace('  <main class="page-width workspace"', '  <div class="page-width lab-navigation">'
                                '<nav class="workspace-nav" aria-label="Lab workspaces">'
                                '<a href="#work-area" aria-current="page">Single region</a>'
                                '<a href="#compare-regions">Compare DNA regions</a></nav>'
                                '</div>\n'
                                '  <main class="page-width workspace"')
            html = html.replace("</main>", "</main>\n" + (WEB / "comparison.html").read_text(encoding="utf-8"))
            html = html.replace('        <fieldset class="form-section" id="target-fields">', """
        <div class="classroom-setup">
          <p id="classroom-context">TP53 · K562 · 100 KB · N-masking</p>
          <label for="classroom-region">Region to change</label>
          <select id="classroom-region" disabled>
            <option value="near">Near the transcription start</option>
            <option value="far">Farther upstream</option>
            <option value="custom" hidden>Advanced setup</option>
          </select>
          <p class="field-hint" id="classroom-interval"></p>
        </div>
        <details class="advanced-settings" id="advanced-settings">
          <summary>Advanced settings</summary>
        <fieldset class="form-section" id="target-fields">""")
            html = html.replace('        <div class="run-area">', '        </details>\n        <div class="run-area">', 1)
            html = html.replace('        <dl class="metrics" id="metrics" hidden>', """
        <section class="result-interpretation" id="single-interpretation" aria-label="Result in plain English" aria-live="polite" hidden>
          <h3>What we saw</h3>
          <p id="single-observation"></p>
          <h3>Takeaway</h3>
          <p id="single-takeaway"></p>
        </section>
        <details class="technical-summary" id="technical-summary" hidden>
          <summary>Technical metrics</summary>
          <dl class="metrics" id="metrics" hidden>""")
            html = html.replace("</dl>", "</dl>\n        </details>", 1)
        html = html.replace("<!-- version links -->", "\n".join(links))
        self.send_content(html.encode(), "text/html; charset=utf-8")

    def do_GET(self):
        key = None
        try:
            self.check_host()
            url = urlsplit(self.path)
            path = url.path
            query = {name: values[0] for name, values in parse_qs(url.query).items()}
            if path in VERSIONS:
                self.send_dashboard(path)
                return
            if path in ASSETS:
                filename, mime = ASSETS[path]
                self.send_content((WEB / filename).read_bytes(), mime)
                return
            if path == "/api/state":
                self.send_json({
                    "hasKey": bool(load_api_key()),
                    "windows": CONTEXT_WINDOWS,
                    "perturbations": {kind.value: kind.label for kind in PerturbationType},
                    "maxReplicates": MAX_REPLICATES,
                    "example": EXAMPLE_INPUT,
                    "demoCells": cell_types("demo", None),
                })
                return
            if path == "/api/classroom":
                self.send_json({"offsets": CLASSROOM_OFFSETS, "width": COMPARISON_WIDTH})
                return
            mode = query.get("mode", "demo")
            if path == "/api/genes":
                self.send_json(search_genes(query.get("q", ""), mode))
                return
            if path == "/api/cell-types":
                key = self.api_key()
                self.send_json(cell_types(mode, key))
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
        job = example_job() if run_id == "example" and not comparison else JOBS.get(run_id)
        track, zoom = query.get("track"), query.get("zoom", "window")
        if comparison and route == ["method-check"]:
            if job.method_check is None:
                raise LookupError("Run the method check first.")
            self.send_json(job.method_check.status())
            return
        if comparison and route == ["summary"]:
            self.send_json(comparison_payload(job, track))
            return
        if comparison and route:
            job = comparison_region(job, int(query.get("region", 0)))
        if not route:
            self.send_json(job.status())
        elif route == ["result"]:
            self.send_json(result_payload(job, track, zoom))
        elif len(route) == 2 and route[0] == "export":
            theme = TRACK_THEMES.get(query.get("design")) if comparison else None
            content, mime, filename = export_result(job, route[1], track, zoom, int(query.get("bin", 1)), theme)
            self.send_content(content, mime, filename=filename)
        else:
            raise LookupError("This result is unavailable.")

    def do_POST(self):
        key = None
        try:
            self.check_host()
            parts = self.path.strip("/").split("/")
            method_check = len(parts) == 4 and parts[:2] == ["api", "comparisons"] and parts[3] == "method-check"
            compare_preview = self.path == "/api/comparisons/design"
            if not method_check and self.path not in {"/api/design", "/api/runs", "/api/comparisons", "/api/comparisons/design"}:
                raise LookupError("This endpoint is unavailable.")
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 16_384 or self.headers.get_content_type() != "application/json":
                raise ValueError("Send the experiment settings as JSON.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Send a JSON object with the experiment settings.")
            running = self.path != "/api/design" and not compare_preview
            comparison = compare_preview or method_check or self.path == "/api/comparisons"
            if comparison and data.get("mode", "live") != "live":
                raise ValueError("Version 2 comparisons use the AlphaGenome API.")
            mode = "live" if comparison else data.get("mode", "demo")
            if running and mode == "live":
                key = self.api_key()
                if not key:
                    raise ValueError("Enter your AlphaGenome API key before running a live experiment.")
            if comparison:
                if method_check:
                    check = JOBS.start_method_check(parts[2], key)
                    self.send_json(check.status(), HTTPStatus.ACCEPTED)
                    return
                plans, exons, preview = comparison_design(data, key, for_run=running)
                if compare_preview:
                    self.send_json(preview)
                    return
                run_id = JOBS.start(plans, exons, mode, key, comparison=True)
                self.send_json({"id": run_id}, HTTPStatus.ACCEPTED)
                return
            params, exons, design = make_design(data, key, for_run=running)
            if not running:
                self.send_json(design)
            elif design["errors"]:
                raise ValueError(" ".join(design["errors"]))
            else:
                run_id = JOBS.start(params, exons, mode, key)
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
