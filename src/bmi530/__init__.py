"""AlphaGenome in-silico perturbation lab (BMI530 final project)."""


def main() -> None:
    """Launch the Streamlit GUI (entry point for the ``bmi530`` command)."""
    import sys
    from pathlib import Path

    from streamlit.web import cli

    app = Path(__file__).with_name("app.py")
    sys.argv = ["streamlit", "run", str(app), *sys.argv[1:]]
    sys.exit(cli.main())
