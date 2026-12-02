# Working on Perturbation Lab

- Start the dashboard with `uv run app.py`. Use focused desktop checks for routine changes. Run the full test suite or check other devices when requested.
- Preserve Version 1 as its own workspace. Version 2 uses AlphaGenome live predictions and has both Single region and Compare DNA regions. Use synthetic data only for Version 1 Demo or internal verification. Keep keys in the local `.env` file or in memory.
- Use the original lower-right page corner for version switching on every dashboard version.
- Python uses 0-based, end-exclusive coordinates. The dashboard and exported track CSV show 1-based positions. Keep conversions explicit and handle transcription start sites on both strands.
- Compare reference and perturbed signals within the same RNA-seq track. Calculate the difference as perturbed minus reference.
- The dashboard is for students and classroom demos. Keep the reference, edited interval, and prediction curves aligned on one genomic axis. Use genomic coordinates and signal plots as the visual focus and avoid double-helix imagery.
