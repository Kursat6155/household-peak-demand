# Contributing

Thanks for your interest in this project.

1. Open an issue first for bug reports or feature ideas, using the templates.
2. Fork the repository and create a branch for your change.
3. Install the package in editable mode with the development tools:

   ```bash
   pip install -e ".[dev]"
   ```

4. Run the checks before you open a pull request:

   ```bash
   ruff check .
   pytest -q
   ```

5. Keep changes small and focused. Add a synthetic unit test for new behaviour and
   update `README.md` or `docs/METHOD.md` if a method or reported number changes.

Please write in professional English and do not commit the downloaded dataset or any
other large data file.
