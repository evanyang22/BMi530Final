# Working on Perturbation Lab

- Start the dashboard with `uv run app.py`. Use focused desktop checks for routine changes. Run the full test suite or check other devices when requested.
- Preserve Version 1 as its own workspace. Version 2 uses AlphaGenome live predictions and has both Single region and Compare DNA regions. Use synthetic data only for Version 1 Demo or internal verification. Keep keys in the local `.env` file or in memory.
- Use the original lower-right page corner for version switching on every dashboard version.
- Python uses 0-based, end-exclusive coordinates. The dashboard and exported track CSV show 1-based positions. Keep conversions explicit and handle transcription start sites on both strands.
- Compare reference and perturbed signals within the same RNA-seq track. Calculate the difference as perturbed minus reference.
- The dashboard is for students and classroom demos. Keep the reference, edited interval, and prediction curves aligned on one genomic axis. Use genomic coordinates and signal plots as the visual focus and avoid double-helix imagery.

### Development Server Management

- Before starting a development server, check whether an existing server is already running for the current project. Reuse the existing server whenever possible.
- Use port 8501 as the default development port for this project.
- Do not automatically start a server on another port if the intended port is occupied. Inspect the existing process first.
- Do not terminate unrelated processes or servers belonging to other projects.
- After completing browser testing, stop any temporary development servers you started, unless the user explicitly requests that they remain running.
- Report the URL, port, and PID of any development server left running.
