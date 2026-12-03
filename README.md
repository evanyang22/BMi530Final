# Perturbation Lab

BMI530 final project. Use AlphaGenome to compare predicted RNA-seq before and after changing a selected region of human reference DNA.

## Start

From the project folder:

```sh
uv run app.py
```

Open [http://127.0.0.1:8501](http://127.0.0.1:8501). Press **Control+C** in the same terminal to stop. To use another port, run `uv run app.py --port 8502`.

## Try the dashboard

1. In **Single Region**, choose the gene, cell type, context window, and editing method in the setup card. The region can be relative to the transcription start, the gene body, or custom coordinates. The map previews the interval before the first prediction.
2. Select **Run Prediction** to compare reference and perturbed RNA-seq. Use the track and zoom controls to inspect the signal. Experiment Results shows exon sums, individual runs, and sequence quality control.
3. In **Comparison**, run the same settings on eight fixed 500 bp upstream intervals. Masking takes nine predictions and either shuffle takes 41. Bars show the average remaining exon signal, and dots show the individual shuffle runs. Select an interval to inspect its signal beside the conclusion.

The dashboard supports 100 KB, 500 KB, and 1 MB context windows. Masking creates one edited sequence per interval. GC shuffle and dinucleotide shuffle create five reproducible sequences per interval. **Appearance** offers Frosted and Liquid Glass for the current workspace. See the [UML diagrams](docs/uml.md) for the architecture and request flows.

## AlphaGenome API

The server reads the `ALPHAGENOME_API_KEY` environment variable or the project's local `.env` file. You can also click the connection icon to paste a key for the current page. A pasted key stays in memory until reload.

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
| `app.py` | Dashboard requests and experiment jobs. Run this script to start the app. |
| `web/` | React and Three.js source, Vite configuration, and built assets. |
| `scripts/genome.py` | Genomic coordinates, gene annotations, and reference DNA. |
| `scripts/experiment.py` | Experiment settings, sequence changes, and AlphaGenome predictions. |
| `scripts/results.py` | RNA-seq comparisons and summary statistics. |
| [`alphagenome_api_walkthrough.ipynb`](alphagenome_api_walkthrough.ipynb) | An interactive tutorial with saved AlphaGenome results and Chinese explanations. |
| [`AGENTS.md`](AGENTS.md) | Short repository instructions for coding agents. |

`pyproject.toml` lists dependencies, `uv.lock` pins their resolved versions, and `.python-version` selects the local Python version. `uv` installs dependencies into the local `.venv/` folder.

Adjust the background geometry, palette, motion, and pointer response in [`dnaConfig.ts`](web/src/dnaConfig.ts). The Python server serves the included Vite build from `web/static/`. To rebuild, use Node.js 22.12+ and run:

```sh
cd web
npm ci
npm run build
```
