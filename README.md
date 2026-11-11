# AlphaGenome Perturbation Lab

A point-and-click tool for **in-silico perturbation experiments** on
[AlphaGenome](https://github.com/google-deepmind/alphagenome). You pick a gene, a
cell type and a context window, perturb a region of the input DNA, and compare
AlphaGenome's predicted RNA-seq for the reference and perturbed sequences.

BMI530 final project.

## What it does

1. **Target**: choose a gene (GENCODE v46, hg38), a cell type or tissue that has
   AlphaGenome RNA-seq tracks, and a context window (16 KB, 100 KB, 500 KB or 1 MB).
   The window is centred on the gene's TSS.
2. **Perturbation**: choose one of three perturbation types:

   | Type | What changes | What is preserved |
   |---|---|---|
   | Dinucleotide shuffle | Motifs and base order | Every 2-mer count (so GC% and CpG count too), plus the first and last base |
   | GC shuffle | Base order, including CpGs | Exact base composition (GC%) |
   | N-masking | All sequence information | Length only |

   Region presets fill in editable coordinates. The presets are *relative to TSS*
   (for example promoter = 2 kb upstream / 500 bp downstream, strand-aware),
   *gene body* or *custom*. Shuffles are run as `N` replicates from a seed, so
   results are reproducible.
3. **Run**: the app fetches the reference sequence from UCSC. It makes one
   perturbed copy per replicate and sends every sequence to AlphaGenome
   (`predict_sequence`, RNA-seq output, the selected ontology term).
4. **Results**:
   - An overlay of reference vs. perturbed tracks (mean ± SD)
   - A per-base difference track
   - A gene annotation with the perturbed region highlighted
   - A gene-level summary: predicted RNA-seq summed over the gene's exons, with log2 fold change ± SD
   - Sequence QC (GC%, identity to reference)
   - CSV, PNG and JSON downloads

## Setup

Requires [uv](https://docs.astral.sh/uv/) and Python 3.14.

> **OneDrive note:** this folder is synced by OneDrive, which blocks uv from
> managing a `.venv` here. Keep the virtual environment outside OneDrive by
> setting `UV_PROJECT_ENVIRONMENT`. `run_app.ps1` does this for you.

```powershell
$env:UV_PROJECT_ENVIRONMENT = "$HOME\.venvs\bmi530"
$env:UV_LINK_MODE = "copy"
uv sync
```

### API key

Get an AlphaGenome API key from <https://deepmind.google.com/science/alphagenome>.
Copy `.env.example` to `.env` and add your key:

```
ALPHAGENOME_API_KEY=your-key-here
```

`.env` is git-ignored. You can also paste the key into the sidebar at run time.
**No key yet?** Choose *Demo (synthetic, offline)* in the sidebar. It replaces
AlphaGenome with a toy model so you can exercise the whole interface. Its numbers
are not biologically meaningful.

## Run

```powershell
.\run_app.ps1
```

Or run it by hand (with the environment variables above set):

```powershell
uv run streamlit run src/bmi530/app.py
```

The first launch downloads the GENCODE annotation (~330 MB) and compacts it to
a ~9 MB file in `~/.cache/bmi530`. Later launches load in under a second.
Override the cache location with `BMI530_CACHE`.

### Example experiment

1. Gene: `TP53`; cell type: K562; window: 1 MB.
2. Perturbation: *Dinucleotide shuffle*; preset: *Relative to TSS*, 2000 bp up / 500 bp down.
3. Replicates: 5; seed: 0. Click **Run experiment**. This makes 6 model calls.
4. Set *Zoom* to *Perturbed region ± flank* to inspect the local effect. Read
   the gene-level log2FC, then download the CSV/PNG.

## Tests

```powershell
uv run pytest
```

The tests use fake sequence and model services, so they need no network or API key.
They cover:

- Shuffle invariants: dinucleotide counts, composition, flanks untouched, seed reproducibility
- Coordinate handling: 1-based ↔ 0-based conversion and strand-aware TSS/promoter
- Parameter validation
- The runner → results pipeline, including an exact N-mask fold change
- Plotting

## Project layout

```
src/bmi530/
  app.py            Streamlit GUI (choose_target / choose_perturbation / show_results)
  experiment.py     PerturbationType, GenomicRegion, GeneInfo, ExperimentParameters (+ validation)
  perturbations.py  dinucleotide_shuffle (Altschul–Erickson), mononucleotide_shuffle, n_mask
  genome_data.py    GeneAnnotation (GENCODE), UCSCSequenceProvider (hg38)
  client.py         AlphaGenomeClient (API wrapper), DemoClient (offline), TrackSet
  runner.py         ExperimentRunner: prepare → send → collect ExperimentResult
  results.py        ResultsProcessor: difference track, exon sums, log2FC, CSV tables
  plots.py          design / tracks / summary figures
tests/              pytest suite
docs/               UMLDiagram_v2.png (updated design) and make_uml.py that draws it
```

![Design diagram](docs/UMLDiagram_v2.png)

## Notes and limitations

- Coordinates in the GUI are 1-based and inclusive (UCSC style). Internally
  they are 0-based and half-open.
- The gene-level summary counts only exons inside the context window. The app
  warns when part of the gene falls outside it.
- The reference prediction also goes through `predict_sequence`, using the
  fetched sequence. Reference and perturbed runs therefore differ *only* in the
  perturbed bases.
- Windows that run past a chromosome end are padded with `N`.
- The app uses AlphaGenome's `v1` client (`alphagenome.models.v1.dna_client`).
