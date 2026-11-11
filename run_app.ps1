# Launch the AlphaGenome Perturbation Lab.
# The virtual environment lives outside OneDrive because OneDrive blocks uv from managing .venv here.
$env:UV_PROJECT_ENVIRONMENT = "$HOME\.venvs\bmi530"
$env:UV_LINK_MODE = "copy"
Set-Location $PSScriptRoot
uv run streamlit run src/bmi530/app.py @args
