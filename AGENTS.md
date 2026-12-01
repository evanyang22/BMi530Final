# Working on Perturbation Lab

- Start the dashboard with `uv run app.py` and run the offline tests with `uv run pytest`. See [README.md](README.md) for the directory map and notebook command.
- Use the offline Demo for routine checks. Label synthetic data as Demo and use the configured AlphaGenome key for live predictions. Keep keys in the local `.env` file or in memory.
- Python uses 0-based, end-exclusive coordinates. The dashboard and exported track CSV show 1-based positions. Keep conversions explicit and handle transcription start sites on both strands.
- Compare reference and perturbed signals within the same RNA-seq track. Calculate the difference as perturbed minus reference.
- The dashboard is for students and classroom demos. Keep the reference, edited interval, and prediction curves aligned on one genomic axis. Use genomic coordinates and signal plots as the visual focus and avoid double-helix imagery.
