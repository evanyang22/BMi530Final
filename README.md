# Perturbation Lab

BMI530 final project. Use AlphaGenome to compare predicted RNA-seq before and after changing a selected region of human reference DNA.

## Start

From the project folder:

```sh
uv run app.py
```

Open [http://127.0.0.1:8501](http://127.0.0.1:8501). Press **Control+C** in the same terminal to stop. To use another port, run `uv run app.py --port 8502`.

## Try the dashboard

Open [Version 2](http://127.0.0.1:8501/v2) for the AlphaGenome workspace. **Single region** starts with a near or far TP53 classroom preset. Use **Advanced settings** to change the gene, cell type, or context window. **Compare DNA regions** uses that setup to mask eight 500 bp regions upstream of the selected gene. It expands the context window when needed to fit all eight regions. Select a region on the map or chart to see its RNA-seq tracks. Once the comparison finishes, **Run method check** shuffles each region three times and compares the group results.

Use the lower-right page corner to switch between all three versions. [Version 3](http://127.0.0.1:8501/v3) places the live AlphaGenome workspaces above the interactive DNA particle background. Switch between **Single Region** and **Comparison** using the centered control. Open **Appearance** to compare Frosted and Liquid on the current workspace without losing the selected result.

See the [Version 3 UML diagrams](docs/version-3-uml.md) for the React components, Python classes, and prediction workflows.

In Version 1, run a single-region experiment:

1. The page opens with a labeled synthetic TP53 example. The orange band marks the changed DNA, and each graph uses the same genomic axis. Select **Zoom to perturbed region** to inspect the interval.
2. Choose a gene, cell type, context window, and perturbation. Set the interval relative to the transcription start, use the gene body, or enter your own coordinates. Edit the region field to use custom coordinates. Coordinates shown on the page and in CSVs are 1-based and inclusive.
3. Review the region, then run the experiment. The model receives the full context sequence for the reference and for each perturbed replicate. Random shuffles use the selected seed.
4. Compare the predicted signals and inspect the gene summary, per-replicate results, and sequence QC. Download the tracks or summary as CSV or PNG, or the experiment settings and QC as JSON.

The built-in TP53 example and its Demo runs use a synthetic sequence and synthetic model output. They can run without a network once Python dependencies are installed. Searching the full gene catalog can download the GENCODE v46 annotation (about 330 MB once). Demo runs with other genes fetch their reference sequence from UCSC. The annotation index is cached locally. Set `BMI530_CACHE` to use a different location.

## AlphaGenome API

Versions 2 and 3 use the server's `ALPHAGENOME_API_KEY` environment variable or the project’s local `.env` file automatically. In Version 3, click **AlphaGenome** to paste a key for the current page. A pasted key stays in memory until reload. `.env` is ignored by Git, so each person running a clone can provide their own key. In Version 1, select **AlphaGenome API** in the header.

```dotenv
ALPHAGENOME_API_KEY=your-key-here
```

The server reads the key and calls AlphaGenome v1 for RNA-seq tracks. It fetches the human hg38 reference sequence from UCSC. Predictions describe model behavior. The gene-level comparison sums signal over the exons inside the context window.

## Explore the API in a notebook

The Chinese walkthrough shows the DNA input, the exact prediction request, the returned arrays and track metadata, and a before/after plot. Dropdowns and sliders explore the returned data. A full run makes two live predictions using the key in `.env`.

```sh
uv run --group notebook jupyter lab alphagenome_api_walkthrough.ipynb
```

Run the cells in order with **Shift+Enter**. In VS Code, select this project's `.venv/bin/python` as the notebook kernel.

## Code layout

| Path | What it does |
| --- | --- |
| `app.py` | Dashboard requests, experiment jobs, and downloads. Run this script to start the app. |
| `web/` | Shared dashboard HTML, CSS, and JavaScript, plus the Version 2 comparison workspace and stylesheet. |
| `scripts/genome.py` | Genomic coordinates, gene annotations, and reference DNA. |
| `scripts/experiment.py` | Experiment settings, sequence changes, and AlphaGenome or Demo predictions. |
| `scripts/results.py` | RNA-seq comparisons, summary tables, and PNG exports. |
| [`alphagenome_api_walkthrough.ipynb`](alphagenome_api_walkthrough.ipynb) | An interactive tutorial with saved AlphaGenome results and Chinese explanations. |
| [`AGENTS.md`](AGENTS.md) | Short repository instructions for coding agents. |

`pyproject.toml` lists dependencies, `uv.lock` pins their resolved versions, and `.python-version` selects the local Python version. `uv` installs dependencies into the local `.venv/` folder.

Version 3's React and Three.js source lives in `web/version-3/src/`. Adjust the strand geometry, palette, motion, and pointer response in [`dnaConfig.ts`](web/version-3/src/dnaConfig.ts). The Python server serves the included Vite build from `web/version-3/static/`. To rebuild after editing Version 3, use Node.js 22.12+ and run:

```sh
cd web/version-3
npm ci
npm run build
```
